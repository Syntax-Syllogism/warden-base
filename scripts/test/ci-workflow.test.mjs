import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import test from 'node:test';

const workflow = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');

test(
  'scratch-org isolates Salesforce state and cleans up after success or failure',
  { skip: process.platform === 'win32' },
  (t) => {
    const step = workflow.match(
      /^ {6}- name: Deploy and test base in a scratch org\n(?: {8}[^\n]*\n)*? {8}run: \|\n((?: {10}[^\n]*\n)+)/m,
    );
    assert.ok(step);
    const script = step[1].replace(/^ {10}/gm, '');
    const root = mkdtempSync(join(tmpdir(), 'warden-ci-test-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const runnerTemp = join(root, 'runner temp');
    const originalHome = join(root, 'original-home');
    const log = join(root, 'cli.log');
    const shellOutput = join(root, 'shell.log');
    mkdirSync(runnerTemp);
    mkdirSync(originalHome);
    writeFileSync(
      join(root, 'sf'),
      `#!/usr/bin/env bash
set -eu
[[ "$HOME" == "$RUNNER_TEMP"/warden-base-sf.* && -d "$HOME" ]]
[[ -z "\${DEVHUB_SFDX_AUTH_URL+x}" ]]
[[ "\${!#}" == --json ]]
printf '%s %s\n' "$1" "$2" >> "$TEST_LOG"
case "$1 $2" in
  "org login")
    [[ "$5" == "$HOME/devhub-auth" && "$(cat "$5")" == test-auth ]]
    touch "$HOME/devhub-credential"
    [[ "$FAIL_AT" != login ]] || exit 17
    ;;
  "org create")
    [[ -f "$HOME/devhub-credential" && ! -e "$HOME/devhub-auth" ]]
    [[ "$4 $5" == "--target-dev-hub devHub" ]]
    ;;
  "project deploy")
    [[ "$FAIL_AT" != deploy ]] || exit 18
    ;;
  "org logout")
    [[ "$*" == "org logout --target-org devHub --no-prompt --json" ]]
    [[ -f "$HOME/devhub-credential" ]]
    [[ "$FAIL_AT" != logout ]] || exit 19
    ;;
esac
`,
      { mode: 0o700 },
    );

    const fullRun = ['org login', 'org create', 'project deploy', 'apex run', 'org delete', 'org logout'];
    for (const [failAt, status, calls] of [
      ['', 0, fullRun],
      ['login', 17, ['org login', 'org logout']],
      ['deploy', 18, fullRun.filter((call) => call !== 'apex run')],
      ['logout', 0, fullRun],
    ]) {
      writeFileSync(log, '');
      const output = openSync(shellOutput, 'w');
      try {
        const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', script], {
          stdio: ['ignore', output, output],
          env: {
            ...process.env,
            PATH: [root, dirname(process.execPath), process.env.PATH].join(delimiter),
            HOME: originalHome,
            RUNNER_TEMP: runnerTemp,
            DEVHUB_SFDX_AUTH_URL: 'test-auth',
            DEVHUB_ALIAS: 'devHub',
            TEST_LOG: log,
            FAIL_AT: failAt,
          },
        });
        assert.ifError(result.error);
        assert.equal(result.status, status, readFileSync(shellOutput, 'utf8'));
      } finally {
        closeSync(output);
      }
      assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), calls);
      assert.deepEqual(readdirSync(runnerTemp), []);
      assert.deepEqual(readdirSync(originalHome), []);
    }
  },
);

test('release assets require the tag to match the contract version', { skip: process.platform === 'win32' }, (t) => {
  const publish = readFileSync(new URL('../../.github/workflows/publish.yml', import.meta.url), 'utf8');
  const step = publish.match(
    /^ {6}- name: Upload contract and setup bundle\n(?: {8}[^\n]*\n)*? {8}run: \|\n((?: {10}[^\n]*\n)+)/m,
  );
  assert.ok(step);
  const script = step[1].replace(/^ {10}/gm, '');
  const root = mkdtempSync(join(tmpdir(), 'warden-release-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'scripts'));
  writeFileSync(join(root, 'contract.json'), '{"version":"0.3.0"}');
  writeFileSync(join(root, 'scripts', 'setup-bundle.mjs'), "console.log('warden-base-setup-0.3.0.zip');");
  writeFileSync(join(root, 'gh'), '#!/usr/bin/env bash\nprintf "%s\\n" "$@"\n', { mode: 0o700 });

  const log = join(root, 'shell.log');
  for (const [tag, status] of [
    ['v0.3.0', 0],
    ['0.3.0', 0],
    ['v0.2.0', 1],
  ]) {
    const output = openSync(log, 'w');
    try {
      const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', script], {
        cwd: root,
        stdio: ['ignore', output, output],
        env: {
          ...process.env,
          PATH: [root, dirname(process.execPath), process.env.PATH].join(delimiter),
          GITHUB_REPOSITORY: 'Syntax-Syllogism/warden-base',
          RELEASE_TAG: tag,
        },
      });
      assert.ifError(result.error);
      const lines = readFileSync(log, 'utf8').trim().split('\n');
      assert.equal(result.status, status, lines.join('\n'));
      if (status === 0) {
        assert.deepEqual(lines, [
          'release',
          'upload',
          '--repo',
          'Syntax-Syllogism/warden-base',
          '--clobber',
          '--',
          tag,
          'contract.json',
          'warden-base-setup-0.3.0.zip',
        ]);
      } else {
        assert.deepEqual(lines, ['Release tag v0.2.0 does not match contract version 0.3.0']);
      }
    } finally {
      closeSync(output);
    }
  }
});

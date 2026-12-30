import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import test from 'node:test';
import { readWorkflow, stepRun, workflowStep } from './workflows.mjs';

const ciWorkflowUrl = new URL('../../.github/workflows/ci.yml', import.meta.url);
const publishWorkflowUrl = new URL('../../.github/workflows/publish.yml', import.meta.url);
const workflow = readWorkflow(ciWorkflowUrl);
const publishWorkflow = readWorkflow(publishWorkflowUrl);
const toolVersions = JSON.parse(readFileSync(new URL('../../tool-versions.json', import.meta.url), 'utf8'));

test(
  'scratch-org isolates Salesforce state and cleans up after success or failure',
  { skip: process.platform === 'win32' },
  (t) => {
    const script = stepRun(workflow, 'scratch-org', 'Deploy and test base in a scratch org');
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
  const script = stepRun(publishWorkflow, 'attach-contract', 'Upload contract and setup bundle');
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

test('workflows pin actions, restrict id-token writes, and gate scratch-org to same-repo pull requests', () => {
  const workflows = [
    ['ci.yml', workflow],
    ['publish.yml', publishWorkflow],
  ];
  const idTokenJobs = [];
  const pins = [];
  for (const [file, parsed] of workflows) {
    if (parsed.permissions?.['id-token'] === 'write') idTokenJobs.push(`${file}:root`);
    for (const [jobName, job] of Object.entries(parsed.jobs)) {
      if (job.permissions?.['id-token'] === 'write') idTokenJobs.push(`${file}:${jobName}`);
      if (job.uses) pins.push([`${file}:${jobName}`, job.uses]);
      for (const [index, step] of (job.steps ?? []).entries()) {
        if (step.uses) pins.push([`${file}:${jobName}:${step.name ?? index}`, step.uses]);
      }
    }
  }
  assert.deepEqual(idTokenJobs, ['publish.yml:publish-contract-package']);
  assert.ok(pins.length > 0);
  for (const [location, uses] of pins) {
    assert.match(uses, /^[^@\s]+@[0-9a-f]{40}$/, `${location} must pin a 40-character SHA: ${uses}`);
  }
  assert.equal(
    workflow.jobs['scratch-org'].if,
    "github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository",
  );
});

test('tool version pins drive the workflows and match the documented versions', () => {
  const development = readFileSync(new URL('../../docs/development.md', import.meta.url), 'utf8');
  const escape = (value) => value.replaceAll('.', '\\.');
  assert.match(development, new RegExp(`Node\\.js ${escape(toolVersions.node)}\\b`));
  assert.match(development, new RegExp(`Node ${escape(toolVersions.nodePublish)}\\b`));
  assert.ok(development.includes(`\`afmt\` ${toolVersions.afmt}`));
  assert.ok(development.includes(`pins it to ${toolVersions.sfCli}`));
  assert.ok(development.includes(`Code Analyzer v${toolVersions.codeAnalyzer}`));
  assert.ok(development.includes(`Java ${toolVersions.java}`));
  assert.ok(development.includes('tool-versions.json'));

  const setupNode = (parsed, jobName) => {
    const step = parsed.jobs[jobName].steps.find((entry) => entry.uses?.startsWith('actions/setup-node@'));
    assert.ok(step, `${jobName} is missing a setup-node step`);
    return step;
  };

  for (const [file, parsed] of [
    ['ci.yml', workflow],
    ['publish.yml', publishWorkflow],
  ]) {
    for (const [jobName, job] of Object.entries(parsed.jobs)) {
      if (!job.steps?.some((step) => step.uses?.startsWith('actions/setup-node@'))) continue;
      const readStep = workflowStep(parsed, jobName, 'Read tool versions');
      assert.equal(readStep.id, 'tools', `${file}:${jobName}`);
      assert.ok(readStep.run.includes('tool-versions.json'), `${file}:${jobName}`);
      const readIndex = job.steps.indexOf(readStep);
      const setupIndex = job.steps.indexOf(setupNode(parsed, jobName));
      assert.ok(readIndex < setupIndex, `${file}:${jobName} must read tool versions before setup-node`);
    }
  }

  for (const jobName of ['fast-gate', 'code-analyzer', 'scratch-org']) {
    assert.equal(
      setupNode(workflow, jobName).with['node-version'],
      '${{ steps.tools.outputs.node }}',
      `ci.yml:${jobName}`,
    );
  }
  assert.equal(setupNode(publishWorkflow, 'attach-contract').with['node-version'], '${{ steps.tools.outputs.node }}');
  assert.equal(
    setupNode(publishWorkflow, 'publish-contract-package').with['node-version'],
    '${{ steps.tools.outputs.nodePublish }}',
  );
  const setupJava = workflow.jobs['code-analyzer'].steps.find((entry) => entry.uses?.startsWith('actions/setup-java@'));
  assert.equal(setupJava?.with['java-version'], '${{ steps.tools.outputs.java }}');

  assert.deepEqual(workflowStep(workflow, 'fast-gate', 'Install afmt').env, {
    AFMT_VERSION: '${{ steps.tools.outputs.afmt }}',
    AFMT_SHA256: '${{ steps.tools.outputs.afmtSha256 }}',
  });
  assert.deepEqual(workflowStep(workflow, 'code-analyzer', 'Install Salesforce CLI and Code Analyzer').env, {
    SF_CLI_VERSION: '${{ steps.tools.outputs.sfCli }}',
    CODE_ANALYZER_VERSION: '${{ steps.tools.outputs.codeAnalyzer }}',
  });
  assert.deepEqual(workflowStep(workflow, 'scratch-org', 'Install Salesforce CLI').env, {
    SF_CLI_VERSION: '${{ steps.tools.outputs.sfCli }}',
  });
  assert.match(stepRun(workflow, 'fast-gate', 'Install afmt'), /\$\{AFMT_VERSION\}[\s\S]*\$?\{?AFMT_SHA256\}?/);
  assert.match(
    stepRun(workflow, 'code-analyzer', 'Install Salesforce CLI and Code Analyzer'),
    /\$\{SF_CLI_VERSION\}[\s\S]*\$\{CODE_ANALYZER_VERSION\}/,
  );
  assert.match(stepRun(workflow, 'scratch-org', 'Install Salesforce CLI'), /\$\{SF_CLI_VERSION\}/);

  const rawCi = readFileSync(ciWorkflowUrl, 'utf8');
  const rawPublish = readFileSync(publishWorkflowUrl, 'utf8');
  for (const raw of [rawCi, rawPublish]) {
    for (const match of raw.matchAll(/\$\{\{ steps\.tools\.outputs\.(\w+) \}\}/g)) {
      assert.ok(Object.hasOwn(toolVersions, match[1]), `tool-versions.json is missing ${match[1]}`);
    }
  }
  for (const [label, value] of [
    ['Salesforce CLI', toolVersions.sfCli],
    ['Code Analyzer', toolVersions.codeAnalyzer],
    ['afmt', toolVersions.afmt],
    ['afmt checksum', toolVersions.afmtSha256],
  ]) {
    assert.ok(!rawCi.includes(value), `ci.yml duplicates the ${label} pin`);
    assert.ok(!rawPublish.includes(value), `publish.yml duplicates the ${label} pin`);
  }
});

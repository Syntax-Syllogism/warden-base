import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import test from 'node:test';
import { readWorkflow, stepRun } from './workflows.mjs';

const source = new URL('../../', import.meta.url);
const workflow = readWorkflow(new URL('.github/workflows/publish.yml', source));
const script = new URL('scripts/contract-package.mjs', source);
const contents = readFileSync(new URL('contract.json', source));
const contract = JSON.parse(contents);
const packageName = '@syntax-syllogism/warden-base-contract';

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'warden-package-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const staging = join(root, 'staging');
  mkdirSync(staging);
  mkdirSync(join(root, 'scripts'));
  copyFileSync(script, join(root, 'scripts', 'contract-package.mjs'));
  copyFileSync(new URL('LICENSE', source), join(root, 'LICENSE'));
  return { root, staging, env: { ...process.env, TMPDIR: staging, TMP: staging, TEMP: staging } };
}

test('npm pack includes the byte-identical contract and only the expected package files', (t) => {
  const { root, staging, env } = fixture(t);
  writeFileSync(join(root, 'contract.json'), contents);
  const packageDir = execFileSync(process.execPath, ['scripts/contract-package.mjs'], {
    cwd: root,
    env,
    encoding: 'utf8',
  }).trim();
  assert.equal(dirname(packageDir), staging);
  const manifest = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
  assert.deepEqual(manifest.exports, {
    './contract.json': './contract.json',
    './package.json': './package.json',
  });
  assert.equal(manifest.license, 'MIT');
  assert.equal(manifest.repository.url, 'git+https://github.com/Syntax-Syllogism/warden-base.git');
  assert.equal(manifest.publishConfig.access, 'public');
  assert.deepEqual(readFileSync(join(packageDir, 'contract.json')), contents);
  assert.deepEqual(readFileSync(join(packageDir, 'LICENSE')), readFileSync(new URL('LICENSE', source)));

  const result = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
    cwd: packageDir,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const [pack] = JSON.parse(result.stdout);
  assert.equal(pack.name, packageName);
  assert.equal(pack.version, contract.version);
  assert.deepEqual(pack.files.map(({ path }) => path).sort(), [
    'LICENSE',
    'README.md',
    'contract.json',
    'package.json',
  ]);
});

test('staging rejects missing, malformed, and invalid contracts before creating a package', (t) => {
  const { root, staging, env } = fixture(t);
  const contractPath = join(root, 'contract.json');
  for (const [label, invalid] of [
    ['missing file', undefined],
    ['malformed JSON', '{'],
    ['wrong package', JSON.stringify({ ...contract, package: 'other' })],
    ['wrong version', JSON.stringify({ ...contract, version: '0.1.0-beta' })],
    ['leading zero', JSON.stringify({ ...contract, version: '0.01.0' })],
    ['missing objects', JSON.stringify({ ...contract, objects: {} })],
    ['missing fields', JSON.stringify({ ...contract, objects: { Example: { childRelationships: {} } } })],
    ['missing child relationships', JSON.stringify({ ...contract, objects: { Example: { fields: {} } } })],
    ['missing permission sets', JSON.stringify({ ...contract, permissionSets: undefined })],
  ]) {
    if (invalid !== undefined) writeFileSync(contractPath, invalid);
    const result = spawnSync(process.execPath, ['scripts/contract-package.mjs'], {
      cwd: root,
      env,
      encoding: 'utf8',
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1, label);
    assert.equal(result.stdout, '');
    assert.deepEqual(readdirSync(staging), []);
  }
});

test('contract package publish checks installed dependencies and the generated contract before staging', () => {
  const steps = workflow.jobs['publish-contract-package'].steps;
  const install = steps.findIndex((step) => step.run?.trim() === 'npm ci --ignore-scripts');
  const check = steps.findIndex((step) => step.run?.trim() === 'npm run contract:check');
  const publish = steps.findIndex((step) => step.name === 'Publish contract package');
  assert.ok(install >= 0, 'publish job must install dependencies with npm ci --ignore-scripts');
  assert.ok(check > install, 'publish job must run contract:check after installing dependencies');
  assert.ok(publish > check, 'publish job must run contract:check before staging the package');
});

test(
  'npm release publishes only a valid, matching contract with an absent version',
  { skip: process.platform === 'win32' },
  (t) => {
    const command = stepRun(workflow, 'publish-contract-package', 'Publish contract package');
    const { root, staging, env } = fixture(t);
    const log = join(root, 'npm.log');
    writeFileSync(
      join(root, 'npm'),
      `#!/usr/bin/env bash
set -eu
[[ -f contract.json && -f package.json && "$PWD" == "$TMPDIR"/warden-base-contract-* ]]
printf '%s\n' "$*" >> "$TEST_LOG"
if [[ "$1" == view ]]; then
  case "$REGISTRY_STATE" in
    absent|publish-error) printf '{"error":{"code":"E404"}}\n'; exit 1 ;;
    present) printf '"%s"\n' "$VERSION" ;;
    unexpected) printf '[]\n' ;;
    error) printf '{"error":{"code":"E503"}}\n'; exit 1 ;;
  esac
elif [[ "$1" == publish ]]; then
  [[ "$REGISTRY_STATE" == absent ]]
else
  exit 20
fi
`,
      { mode: 0o700 },
    );
    const view = `view ${packageName}@${contract.version} version --json --prefer-online`;
    const publish = 'publish --access public --provenance --ignore-scripts';
    for (const [tag, registryState, sourceContract, status, calls] of [
      [`v${contract.version}`, 'absent', contents, 0, [view, publish]],
      [contract.version, 'absent', contents, 0, [view, publish]],
      [`v${contract.version}`, 'present', contents, 0, [view]],
      ['v0.0.0', 'absent', contents, 1, []],
      [`v${contract.version}`, 'error', contents, 1, [view]],
      [`v${contract.version}`, 'publish-error', contents, 1, [view, publish]],
      [`v${contract.version}`, 'unexpected', contents, 1, [view]],
      [`v${contract.version}`, 'absent', '{}', 1, []],
    ]) {
      writeFileSync(join(root, 'contract.json'), sourceContract);
      writeFileSync(log, '');
      const result = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', command], {
        cwd: root,
        encoding: 'utf8',
        env: {
          ...env,
          PATH: [root, dirname(process.execPath), process.env.PATH].join(delimiter),
          RELEASE_TAG: tag,
          REGISTRY_STATE: registryState,
          TEST_LOG: log,
          VERSION: contract.version,
        },
      });
      assert.ifError(result.error);
      assert.equal(result.status, status, result.stdout + result.stderr);
      assert.equal(readFileSync(log, 'utf8').trim(), calls.join('\n'));
      assert.deepEqual(readdirSync(staging), []);
    }
  },
);

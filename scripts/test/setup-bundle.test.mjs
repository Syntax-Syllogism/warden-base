import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const source = new URL('../../', import.meta.url);
const script = fileURLToPath(new URL('scripts/setup-bundle.mjs', source));
const { version } = JSON.parse(readFileSync(new URL('contract.json', source), 'utf8'));
const sourceProject = JSON.parse(readFileSync(new URL('sfdx-project.json', source), 'utf8'));

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'warden-setup-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test(
  'setup bundle contains the unpackaged metadata, personas, and a matching Salesforce project',
  { skip: process.platform === 'win32' },
  (t) => {
    const root = fixture(t);
    const filename = execFileSync(process.execPath, [script], {
      cwd: root,
      encoding: 'utf8',
    }).trim();
    assert.equal(filename, `warden-base-setup-${version}.zip`);
    const archive = join(root, filename);
    assert.ok(existsSync(archive));

    const entries = execFileSync('unzip', ['-Z1', archive], { encoding: 'utf8' }).trim().split('\n');
    assert.ok(
      entries.some((entry) => entry.startsWith('sfdx-source/unpackaged/') && entry !== 'sfdx-source/unpackaged/'),
    );
    assert.ok(entries.some((entry) => entry.startsWith('personas/') && entry !== 'personas/'));
    assert.ok(entries.includes('sfdx-project.json'));
    assert.ok(
      entries.every(
        (entry) =>
          entry === 'sfdx-project.json' || entry.startsWith('sfdx-source/unpackaged/') || entry.startsWith('personas/'),
      ),
    );

    const project = JSON.parse(execFileSync('unzip', ['-p', archive, 'sfdx-project.json'], { encoding: 'utf8' }));
    assert.deepEqual(project.packageDirectories, [{ path: 'sfdx-source/unpackaged', default: true }]);
    assert.equal(project.name, sourceProject.name);
    assert.equal(project.namespace, sourceProject.namespace);
    assert.equal(project.sourceApiVersion, sourceProject.sourceApiVersion);
  },
);

test('setup bundle fails with a clear message when zip is missing', { skip: process.platform === 'win32' }, (t) => {
  const root = fixture(t);
  const emptyPath = join(root, 'empty-path');
  mkdirSync(emptyPath);
  const result = spawnSync(process.execPath, [script], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, PATH: emptyPath },
  });
  assert.ifError(result.error);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /requires the 'zip' executable/);
});

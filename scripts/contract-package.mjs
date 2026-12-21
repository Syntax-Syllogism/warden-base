#!/usr/bin/env node
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('../', import.meta.url);
const contents = readFileSync(new URL('contract.json', root));
const contract = JSON.parse(contents.toString('utf8'));
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

if (
  contract?.package !== 'warden-base' ||
  typeof contract.version !== 'string' ||
  contract.version !== contract.version.trim() ||
  !stableVersion.test(contract.version) ||
  !isRecord(contract.objects) ||
  Object.keys(contract.objects).length === 0 ||
  !Object.values(contract.objects).every((object) => isRecord(object?.fields) && isRecord(object.childRelationships)) ||
  !isRecord(contract.permissionSets)
) {
  throw new Error('Expected a warden-base contract with an x.y.z version, objects, and permission sets.');
}

const manifest = {
  name: '@syntax-syllogism/warden-base-contract',
  version: contract.version,
  description: 'Salesforce metadata contract for Warden Base',
  license: 'MIT',
  repository: {
    type: 'git',
    url: 'git+https://github.com/Syntax-Syllogism/warden-base.git',
  },
  publishConfig: { access: 'public' },
  exports: {
    './contract.json': './contract.json',
    './package.json': './package.json',
  },
  files: ['contract.json'],
};

const staging = mkdtempSync(join(tmpdir(), 'warden-base-contract-'));
try {
  writeFileSync(join(staging, 'package.json'), JSON.stringify(manifest, null, 2) + '\n');
  writeFileSync(join(staging, 'contract.json'), contents);
  writeFileSync(
    join(staging, 'README.md'),
    '# Warden Base contract\n\n' +
      'This package contains the Salesforce metadata contract for Warden Base.\n\n' +
      'Load it with `require("@syntax-syllogism/warden-base-contract/contract.json")`.\n',
  );
  copyFileSync(new URL('LICENSE', root), join(staging, 'LICENSE'));
} catch (error) {
  rmSync(staging, { recursive: true, force: true });
  throw error;
}
console.log(staging);

#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(readFileSync(join(root, 'contract.json'), 'utf8'));
const { name, namespace, sourceApiVersion } = JSON.parse(readFileSync(join(root, 'sfdx-project.json'), 'utf8'));
const sourcePath = 'sfdx-source/unpackaged';
const project = {
  packageDirectories: [{ path: sourcePath, default: true }],
  name,
  namespace,
  sourceApiVersion,
};

const filename = `warden-base-setup-${version}.zip`;
const staging = mkdtempSync(join(tmpdir(), 'warden-base-setup-'));
try {
  mkdirSync(join(staging, 'sfdx-source'));
  cpSync(join(root, sourcePath), join(staging, sourcePath), { recursive: true });
  cpSync(join(root, 'personas'), join(staging, 'personas'), { recursive: true });
  writeFileSync(join(staging, 'sfdx-project.json'), JSON.stringify(project, null, 2) + '\n');
  try {
    execFileSync('zip', ['-qr', filename, sourcePath, 'personas', 'sfdx-project.json'], {
      cwd: staging,
      stdio: 'inherit',
    });
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new Error("setup-bundle.mjs requires the 'zip' executable on PATH");
    }
    throw error;
  }
  copyFileSync(join(staging, filename), filename);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
console.log(filename);

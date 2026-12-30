import config from '../../../evidence.config.mjs';
import { contractCheck, readContract } from './contract.mjs';

const requiredLib = [
  'SfError',
  'installPackage',
  'installedVersion',
  'samePackage',
  'soqlLiteral',
  'usernameFor',
  'withPermissionSet',
];

export default function extendContext(ctx, { scenario, options, config: hookConfig = config, cliVersion }) {
  const expected = hookConfig.evidenceCli;
  if (!expected) {
    throw new Error('evidence.config.mjs must pin evidenceCli to an exact version');
  }
  if (cliVersion !== expected) {
    throw new Error(`Evidence CLI ${expected} is required, found ${cliVersion ?? 'an older version'}`);
  }
  for (const name of requiredLib) {
    if (typeof ctx.lib?.[name] !== 'function') {
      throw new Error(`ctx.lib.${name} is missing`);
    }
  }
  if (scenario.requires.exclusive && options.org) {
    throw new Error(`${scenario.name} requires a new scratch org created by the harness`);
  }
  const { installedVersion, samePackage, usernameFor } = ctx.lib;
  return {
    evidenceUsername: (key) => usernameFor(key, ctx.orgInfo.id, config.identityProject),
    checkVersion(packageId = ctx.packageId, file = 'installed') {
      const installed = installedVersion(ctx, { name: config.project });
      const version = installed && { packageId: installed.packageId, version: installed.version };
      ctx.artifact(`scenario/${file}.json`, version);
      const matches = samePackage(version?.packageId, packageId);
      ctx.check(
        `Installed warden-base version is ${packageId}`,
        matches,
        version ? `${version.version} (${version.packageId})` : 'Package missing',
      );
      if (matches && packageId === ctx.packageId && version.version) ctx.packageVersion(version.version);
      return matches;
    },
    contractCheck: () => contractCheck(ctx),
    readContract: () => readContract(ctx.root),
  };
}

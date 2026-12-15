import { INTEGRATION_KEY, PUBLISHER_KEY, smokeWrites, testIdentities } from '../lib/fixtures.mjs';
import { BASE_PERMISSION_SETS, MAINTENANCE } from '../lib/permissions.mjs';
import { bootstrapPersonas, deploySharingRules } from '../lib/sharing.mjs';

export async function prepareSmokeSharing(ctx) {
  await deploySharingRules(ctx);
  const identities = { [INTEGRATION_KEY]: 'warden_operator' };
  if (ctx.user(PUBLISHER_KEY)) identities[PUBLISHER_KEY] = 'warden_publisher';
  bootstrapPersonas(ctx, identities);
}

export default {
  name: 'install-smoke',
  description: 'Package version, schema and CLI writes',
  requires: { package: true, scratch: true },
  identities: (ctx) => testIdentities(ctx, true),
  setup(ctx) {
    const { soqlLiteral } = ctx.lib;
    if (!ctx.checkVersion()) return false;
    const names = BASE_PERMISSION_SETS.map(soqlLiteral).join(', ');
    const permissionSets = ctx.soql(
      `SELECT Name FROM PermissionSet WHERE IsOwnedByProfile = false AND Name IN (${names})`,
    );
    const missing = BASE_PERMISSION_SETS.filter((name) => !permissionSets.some((row) => row.Name === name));
    ctx.check('All four packaged permission sets exist', missing.length === 0, missing.join(', '));
    const custom = ctx.soql(
      `SELECT DeveloperName FROM CustomPermission WHERE DeveloperName = ${soqlLiteral(MAINTENANCE)}`,
    );
    ctx.check('Ledger Maintenance custom permission exists', custom.length === 1);
    return missing.length === 0 && custom.length === 1;
  },
  async run(ctx) {
    await prepareSmokeSharing(ctx);
    await smokeWrites(ctx, 'smoke', { checkBusinessKeys: true, shared: true });
  },
  verify: (ctx) => ctx.contractCheck(),
};

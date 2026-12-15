import { guardedDml, INTEGRATION_KEY, smokeWrites, testIdentities } from '../lib/fixtures.mjs';
import { BASE_PERMISSION_SETS, INTEGRATION } from '../lib/permissions.mjs';
import { sharingModels } from '../lib/sharing.mjs';
import { prepareSmokeSharing } from './install-smoke.mjs';

async function install(ctx, packageId, step) {
  const file = `scenario/${step}.json`;
  try {
    ctx.artifact(file, await ctx.lib.installPackage(ctx.sfJson, packageId, { securityType: ctx.securityType }));
    return true;
  } catch (error) {
    const reportPrefix = 'Package install failed: ';
    const reported = error.message.startsWith(reportPrefix);
    if (!(error instanceof ctx.lib.SfError) && !reported) throw error;
    const detail = reported
      ? JSON.parse(error.message.slice(reportPrefix.length))
      : (error.payload?.result ?? error.payload?.data);
    const failure = [error.name, error.message, JSON.stringify(detail ?? {})].join('\n');
    const betaRefusal =
      /cannotupgradebetapackage|(?:cannot|can't|can not|unable to|not allowed to) upgrade[^.]*?(?:beta|unpromoted)|(?:beta|unpromoted)[^.]*?(?:cannot|can't|can not|not supported|not allowed)[^.]*?upgrad|must [^.]*?uninstall[^.]*?beta/i;
    const fieldConversion = /unsupported custom field type conversion attempted/i.test(failure);
    if (!betaRefusal.test(failure) && !fieldConversion) throw error;
    ctx.artifact(file, { packageId, outcome: 'blocked', message: error.message, detail });
    ctx.block(
      fieldConversion
        ? 'Upgrade blocked: Salesforce requires a reinstall for the field type change'
        : 'Upgrade blocked: no promoted predecessor',
      error.message,
    );
    return false;
  }
}

function snapshot(ctx) {
  return Object.fromEntries(
    Object.keys(ctx.readContract().objects).map((object) => [
      object,
      ctx.soql(`SELECT Id FROM ${object} ORDER BY Id`).map((row) => row.Id),
    ]),
  );
}

export default {
  name: 'install-upgrade',
  description: 'Upgrade, record IDs, guard and schema',
  requires: { package: true, scratch: true, exclusive: true },
  identities: (ctx) => testIdentities(ctx, true),
  deploy(ctx) {
    ctx.metric('upgradeFrom', ctx.upgradeFrom);
    return install(ctx, ctx.upgradeFrom, 'install-predecessor');
  },
  setup(ctx) {
    return ctx.checkVersion(ctx.upgradeFrom, 'installed-before');
  },
  async run(ctx) {
    const shared = sharingModels(ctx).some(
      (row) => row.QualifiedApiName === 'wdn_Persona__c' && row.InternalSharingModel === 'Private',
    );
    if (shared) await prepareSmokeSharing(ctx);
    const before = await smokeWrites(ctx, 'smoke-before', { shared });
    ctx.state.seeded = snapshot(ctx);
    ctx.artifact('scenario/data-before.json', ctx.state.seeded);
    if (await install(ctx, ctx.packageId, 'upgrade')) ctx.state.preUpgradeGrantId = before.grantId;
  },
  async verify(ctx) {
    const { soqlLiteral, withPermissionSet } = ctx.lib;
    if (!ctx.state.preUpgradeGrantId) return;
    if (!ctx.checkVersion(ctx.packageId, 'installed-after')) return;
    await prepareSmokeSharing(ctx);
    const kept = snapshot(ctx);
    ctx.artifact('scenario/data-after.json', kept);
    for (const [object, ids] of Object.entries(ctx.state.seeded)) {
      const missing = ids.filter((id) => !kept[object].includes(id));
      ctx.check(
        `${object} records survived the upgrade`,
        ids.length > 0 && missing.length === 0,
        `${ids.length} before, ${missing.length} missing`,
      );
    }
    ctx.contractCheck();
    withPermissionSet(
      ctx,
      INTEGRATION_KEY,
      INTEGRATION,
      () =>
        guardedDml(ctx, {
          label: 'Upgraded guard blocks edits to the existing Grant',
          operation: 'update',
          record: `new wdn_Provisioned_Grant__c(Id=${soqlLiteral(ctx.state.preUpgradeGrantId)}, wdn_Target_Label__c='Unexpected edit')`,
          mode: 'USER_MODE',
        }),
      BASE_PERMISSION_SETS,
    );
    await smokeWrites(ctx, 'smoke-after', { shared: true });
  },
};

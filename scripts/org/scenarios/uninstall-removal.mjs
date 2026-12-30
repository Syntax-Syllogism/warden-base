import { INTEGRATION_KEY, seedLedger, testIdentities } from '../lib/fixtures.mjs';
import { BASE_PERMISSION_SETS, INTEGRATION, LEDGER_OBJECTS } from '../lib/permissions.mjs';
import { bootstrapPersonas, deploySharingRules, teardownPersonaSharing } from '../lib/sharing.mjs';

const VIEWER_KEY = 'base-viewer';

function exists(ctx, object, id) {
  return ctx.soql(`SELECT Id FROM ${object} WHERE Id = ${ctx.lib.soqlLiteral(id)}`).length > 0;
}

function installedPackage(ctx) {
  return ctx.lib.installedVersion(ctx, { name: 'warden-base' });
}

export default {
  name: 'uninstall-removal',
  description: 'Teardown prerequisites and successful uninstall',
  requires: { package: true, scratch: true },
  identities: (ctx) => testIdentities(ctx, false, [VIEWER_KEY]),
  setup(ctx) {
    if (ctx.securityType !== 'AdminsOnly') {
      throw new Error('uninstall-removal requires --security-type AdminsOnly');
    }
    return ctx.checkVersion();
  },
  async run(ctx) {
    await deploySharingRules(ctx);
    bootstrapPersonas(ctx, { [INTEGRATION_KEY]: 'warden_operator', [VIEWER_KEY]: 'warden_viewer' });
    const { withPermissionSet } = ctx.lib;
    const records = withPermissionSet(
      ctx,
      INTEGRATION_KEY,
      INTEGRATION,
      () => seedLedger(ctx, { name: 'uninstall-removal' }),
      BASE_PERMISSION_SETS,
    );

    const teardown = teardownPersonaSharing(ctx);
    ctx.artifact('scenario/teardown.json', teardown);
    ctx.check(
      'Populated Run, Item and Grant remain before uninstall',
      [
        ['wdn_Reconciliation_Run__c', records.runId],
        ['wdn_Reconciliation_Item__c', records.itemId],
        ['wdn_Provisioned_Grant__c', records.grantId],
      ].every(([object, id]) => exists(ctx, object, id)),
    );

    const artifact = 'scenario/uninstall.json';
    let result;
    try {
      ({ result } = ctx.sfJson(['package', 'uninstall', '--package', ctx.packageId, '--wait', '30']));
    } catch (error) {
      if (!(error instanceof ctx.lib.SfError)) throw error;
      const detail = error.payload?.result ?? error.detail;
      const installed = installedPackage(ctx);
      const retained = ctx.lib.samePackage(installed?.packageId, ctx.packageId);
      const refused = /permission set is assigned to one or more users|assigned to one or more users/i.test(
        error.message,
      );
      ctx.artifact(artifact, {
        outcome: refused && retained ? 'refused' : 'error',
        message: error.message,
        detail,
        records,
      });
      ctx.check('Uninstall removed the package and populated ledger objects', false, error.message);
      return;
    }
    if (result?.Status?.toUpperCase() !== 'SUCCESS') {
      const installed = installedPackage(ctx);
      const retained = ctx.lib.samePackage(installed?.packageId, ctx.packageId);
      const message = [result?.Message, ...(result?.Errors ?? [])].filter(Boolean).join(' ');
      const refused =
        retained && /permission set is assigned to one or more users|assigned to one or more users/i.test(message);
      ctx.artifact(artifact, {
        outcome: refused ? 'refused' : 'incomplete',
        result,
        records,
      });
      ctx.check('Uninstall removed the package and populated ledger objects', false, result?.Status ?? 'Unknown');
      return;
    }

    const objects = ctx.soql(
      `SELECT QualifiedApiName FROM EntityDefinition WHERE QualifiedApiName IN (${LEDGER_OBJECTS.map(
        ctx.lib.soqlLiteral,
      ).join(', ')})`,
    );
    const installed = installedPackage(ctx);
    const removed = installed === null && objects.length === 0;
    ctx.artifact(artifact, {
      outcome: removed ? 'uninstalled' : 'incomplete',
      result,
      records,
      installed,
      objects,
    });
    ctx.check(
      'Uninstall removed the package and populated ledger objects',
      removed,
      removed ? undefined : JSON.stringify({ installed, objects }),
    );
  },
};

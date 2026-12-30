import {
  guardedDml,
  guardedRunDelete,
  holdsMaintenance,
  identityId,
  INTEGRATION_KEY,
  logId,
  seedLedger,
  testIdentities,
} from '../lib/fixtures.mjs';
import { BASE_PERMISSION_SETS, INTEGRATION, MAINTENANCE, VIEWER } from '../lib/permissions.mjs';
import { bootstrapPersonas, deploySharingRules, waitForShares } from '../lib/sharing.mjs';

const OUTSIDER_KEY = 'base-no-group';
const VIEWER_KEY = 'base-viewer';

function logFlag(result, key) {
  return new RegExp(`\\|DEBUG\\|${key}=true\\b`).test(result?.logs ?? '');
}

function denied(operation, record, status) {
  return `
    {
      Database.SaveResult denied = Database.${operation}(${record}, false, AccessLevel.USER_MODE);
      System.assertEquals(false, denied.isSuccess());
      System.assertEquals(StatusCode.${status}, denied.getErrors()[0].getStatusCode(), denied.getErrors()[0].getMessage());
    }
  `;
}

export async function exerciseSharing(ctx) {
  const { withPermissionSet } = ctx.lib;
  const isolate = (key, set, action) => withPermissionSet(ctx, key, set, action, BASE_PERMISSION_SETS);
  const seed = ctx.runAnonymous(`
    wdn_Persona__c persona = new wdn_Persona__c(Name='Sharing Evidence', wdn_Api_Name__c='Sharing_Evidence', wdn_Active__c=true);
    insert persona;
    wdn_Persona_Component__c component = new wdn_Persona_Component__c(
      wdn_Persona__c=persona.Id, wdn_Type__c='Public Group', wdn_Reference__c='wdn_ReadOnly');
    insert component;
    wdn_Persona_Assignment__c assignment = new wdn_Persona_Assignment__c(
      wdn_Persona__c=persona.Id, wdn_User__c='${identityId(ctx, INTEGRATION_KEY)}', wdn_Status__c='Active');
    insert assignment;
    System.debug('PERSONA=' + persona.Id);
    System.debug('COMPONENT=' + component.Id);
    System.debug('ASSIGNMENT=' + assignment.Id);
  `);
  const personaId = logId(seed, 'PERSONA');
  const componentId = logId(seed, 'COMPONENT');
  const assignmentId = logId(seed, 'ASSIGNMENT');
  const { runId, grantId, itemId } = seedLedger(ctx, { name: 'ledger-sharing', personaId, assignmentId, asUser: null });
  const targets = [
    ['wdn_Persona__c', personaId],
    ['wdn_Persona_Assignment__c', assignmentId],
    ['wdn_Provisioned_Grant__c', grantId],
    ['wdn_Reconciliation_Run__c', runId],
  ];
  await waitForShares(ctx, targets);

  const inaccessible = 'INSUFFICIENT_ACCESS_OR_READONLY';
  const run = `new wdn_Reconciliation_Run__c(Id='${runId}', wdn_Applied_Count__c=2)`;
  const grant = `new wdn_Provisioned_Grant__c(Id='${grantId}', wdn_Revoked_On__c=System.now(), wdn_Revoked_By_Run__c='${runId}')`;
  const assignment = `new wdn_Persona_Assignment__c(Id='${assignmentId}', wdn_Status__c='Revoked')`;
  const item = `new wdn_Reconciliation_Item__c(wdn_Reconciliation_Run__c='${runId}', wdn_User_Key__c='other-owner', wdn_Status__c='Planned')`;
  const outsiderResult = isolate(OUTSIDER_KEY, INTEGRATION, () =>
    ctx.runAnonymous(
      `
      wdn_Reconciliation_Run__c own = new wdn_Reconciliation_Run__c(wdn_Mode__c='Preview');
      Database.insert(own, true, AccessLevel.USER_MODE);
      Database.update(new wdn_Reconciliation_Run__c(Id=own.Id, wdn_Applied_Count__c=1), true, AccessLevel.USER_MODE);
      System.assertEquals(1, [SELECT count() FROM wdn_Reconciliation_Run__c WHERE Id=:own.Id WITH USER_MODE]);
      ${targets.map(([object, id]) => `System.assertEquals(0, [SELECT count() FROM ${object} WHERE Id='${id}' WITH USER_MODE]);`).join('\n')}
      ${[run, grant, assignment].map((record) => denied('update', record, inaccessible)).join('\n')}
      ${denied('insert', item, 'INSUFFICIENT_ACCESS_ON_CROSS_REFERENCE_ENTITY')}
      System.debug('RUN=' + own.Id);
      System.debug('OUTSIDER_OK=true');
    `,
      { asUser: OUTSIDER_KEY },
    ),
  );
  const outsider = logId(outsiderResult, 'RUN');
  ctx.check(
    'Integration outside the groups can write its own Run and is denied cross-owner access',
    logFlag(outsiderResult, 'OUTSIDER_OK'),
    outsider,
  );

  const hidden = `System.assertEquals(0, [SELECT count() FROM wdn_Reconciliation_Run__c WHERE Id='${outsider}' WITH USER_MODE]);`;
  const writerResult = isolate(INTEGRATION_KEY, INTEGRATION, () =>
    ctx.runAnonymous(
      `
    ${hidden}
    ${[run, grant, assignment].map((record) => `Database.update(${record}, true, AccessLevel.USER_MODE);`).join('\n')}
    Database.insert(${item}, true, AccessLevel.USER_MODE);
    System.debug('WRITER_OK=true');
  `,
      { asUser: INTEGRATION_KEY },
    ),
  );
  ctx.check(
    'Read/Write member updates admin-owned records and cannot see the non-member Run',
    logFlag(writerResult, 'WRITER_OK'),
  );

  const viewerResult = isolate(VIEWER_KEY, VIEWER, () =>
    ctx.runAnonymous(
      `
    ${hidden}
    ${[...targets, ['wdn_Reconciliation_Item__c', itemId], ['wdn_Persona_Component__c', componentId]].map(([object, id]) => `System.assertEquals(1, [SELECT count() FROM ${object} WHERE Id='${id}' WITH USER_MODE]);`).join('\n')}
    System.debug('VIEWER_OK=true');
  `,
      { asUser: VIEWER_KEY },
    ),
  );
  const viewerWithEditResult = isolate(VIEWER_KEY, INTEGRATION, () =>
    ctx.runAnonymous(
      `
    System.assertEquals(1, [SELECT count() FROM wdn_Reconciliation_Run__c WHERE Id='${runId}' WITH USER_MODE]);
    ${denied('update', run, inaccessible)}
    System.debug('VIEWER_WITH_EDIT_OK=true');
  `,
      { asUser: VIEWER_KEY },
    ),
  );
  ctx.check(
    'Read Only member sees member-owned records but cannot edit them even with Integration',
    logFlag(viewerResult, 'VIEWER_OK') && logFlag(viewerWithEditResult, 'VIEWER_WITH_EDIT_OK'),
  );
  ctx.artifact('scenario/cross-owner-sharing.json', {
    personaId,
    assignmentId,
    runId,
    grantId,
    itemId,
    nonMemberRunId: outsider,
  });
}

export function exerciseGuard(ctx, { grantId, runId, itemId }) {
  const item = `new wdn_Reconciliation_Item__c(Id='${itemId}')`;
  const grant = `new wdn_Provisioned_Grant__c(Id='${grantId}')`;
  const grantUpdate = (fields) => `new wdn_Provisioned_Grant__c(Id='${grantId}', ${fields})`;
  const blocked = (label, operation, record) =>
    guardedDml(ctx, { label, operation, record, mode: operation === 'update' ? 'USER_MODE' : undefined });
  blocked('Ordinary Grant edit blocked', 'update', grantUpdate("wdn_Target_Label__c='Unexpected edit'"));
  blocked('Grant delete blocked', 'delete', grant);
  guardedRunDelete(ctx, 'Run delete blocked');
  blocked('Item delete blocked', 'delete', item);

  const stamped = ctx.runAnonymous(
    `
    Database.update(${grantUpdate(`wdn_Revoked_On__c=System.now(), wdn_Revoked_By_Run__c='${runId}'`)}, true, AccessLevel.USER_MODE);
    Database.update(new wdn_Reconciliation_Run__c(Id='${runId}', wdn_Applied_Count__c=1), true, AccessLevel.USER_MODE);
    Database.update(new wdn_Reconciliation_Item__c(Id='${itemId}', wdn_Status__c='Applied'), true, AccessLevel.USER_MODE);
    wdn_Provisioned_Grant__c revoked = [
      SELECT wdn_Revoked_On__c, wdn_Revoked_By_Run__c
      FROM wdn_Provisioned_Grant__c
      WHERE Id='${grantId}'
      WITH USER_MODE
    ];
    System.debug('STAMPED=' + (revoked.wdn_Revoked_On__c != null && revoked.wdn_Revoked_By_Run__c == '${runId}'));
    wdn_Reconciliation_Run__c updatedRun = [
      SELECT wdn_Applied_Count__c
      FROM wdn_Reconciliation_Run__c
      WHERE Id='${runId}'
      WITH USER_MODE
    ];
    System.debug('RUN_UPDATED=' + (updatedRun.wdn_Applied_Count__c == 1));
    wdn_Reconciliation_Item__c updatedItem = [
      SELECT wdn_Status__c
      FROM wdn_Reconciliation_Item__c
      WHERE Id='${itemId}'
      WITH USER_MODE
    ];
    System.debug('ITEM_UPDATED=' + (updatedItem.wdn_Status__c == 'Applied'));
  `,
    { asUser: INTEGRATION_KEY },
  );
  ctx.check('First two-field revocation stamp accepted', logFlag(stamped, 'STAMPED'));
  ctx.check('Run and Item field updates accepted', logFlag(stamped, 'RUN_UPDATED') && logFlag(stamped, 'ITEM_UPDATED'));
  blocked(
    'Second revocation stamp blocked',
    'update',
    grantUpdate(`wdn_Revoked_On__c=System.now().addDays(1), wdn_Revoked_By_Run__c='${runId}'`),
  );
  blocked(
    'Clearing the revocation stamp blocked',
    'update',
    grantUpdate('wdn_Revoked_On__c=null, wdn_Revoked_By_Run__c=null'),
  );
}

export function maintenancePurge(ctx, { grantId, runId }) {
  return ctx.lib.withPermissionSet(
    ctx,
    OUTSIDER_KEY,
    MAINTENANCE,
    () => {
      if (!holdsMaintenance(ctx, OUTSIDER_KEY)) throw new Error(`${OUTSIDER_KEY} does not hold ${MAINTENANCE}`);
      return ctx.runAnonymous(
        `
    Database.delete(new wdn_Provisioned_Grant__c(Id='${grantId}'), true, AccessLevel.USER_MODE);
    Database.delete(new wdn_Reconciliation_Run__c(Id='${runId}'), true, AccessLevel.USER_MODE);
  `,
        { asUser: OUTSIDER_KEY },
      );
    },
    BASE_PERMISSION_SETS,
  );
}

function exists(ctx, object, id) {
  return ctx.soql(`SELECT Id FROM ${object} WHERE Id = ${ctx.lib.soqlLiteral(id)}`).length > 0;
}

function observeUninstall(ctx, records) {
  const { installedVersion, samePackage, SfError } = ctx.lib;
  const name = 'scenario/uninstall.json';
  const before =
    exists(ctx, 'wdn_Reconciliation_Run__c', records.runId) &&
    exists(ctx, 'wdn_Reconciliation_Item__c', records.itemId);
  ctx.check('Run and Item remain before uninstall', before);
  let result;
  try {
    ({ result } = ctx.sfJson(['package', 'uninstall', '--package', ctx.packageId, '--wait', '30']));
  } catch (error) {
    if (!(error instanceof SfError)) throw error;
    const detail = error.payload?.result ?? error.detail;
    const refusal = /uninstall.+(?:failed|refus|blocked)|(?:cannot|unable to) uninstall|dependen|referenc/i.test(
      error.message,
    );
    const retained = samePackage(installedVersion(ctx, { name: 'warden-base' })?.packageId, ctx.packageId);
    ctx.artifact(name, { outcome: refusal && retained ? 'refused' : 'error', message: error.message, detail, records });
    ctx.check('Salesforce refused uninstall and retained the package', refusal && retained, error.message);
    return;
  }
  const installed = installedVersion(ctx, { name: 'warden-base' });
  if (result?.Status?.toUpperCase() !== 'SUCCESS') {
    const refused = /^(?:error|failed)$/i.test(result?.Status) && samePackage(installed?.packageId, ctx.packageId);
    ctx.artifact(name, { outcome: refused ? 'refused' : 'incomplete', result, records });
    ctx.check('Salesforce returned an uninstall outcome', refused, result?.Status ?? 'Unknown');
    return;
  }
  const objects = ctx.soql(
    "SELECT QualifiedApiName FROM EntityDefinition WHERE QualifiedApiName = 'wdn_Reconciliation_Run__c'",
  );
  const removed = installed === null && objects.length === 0;
  ctx.artifact(name, { outcome: removed ? 'uninstalled' : 'incomplete', result, records, installed, objects });
  ctx.check('Uninstall removed the package and its populated Run object', removed);
}

export default {
  name: 'ledger-lifecycle',
  description: 'Guard, purge and uninstall',
  requires: { package: true, scratch: true },
  identities: (ctx) => testIdentities(ctx, false, [OUTSIDER_KEY, VIEWER_KEY]),
  setup(ctx) {
    if (ctx.securityType !== 'AdminsOnly') {
      throw new Error('ledger-lifecycle requires --security-type AdminsOnly');
    }
    return ctx.checkVersion();
  },
  async run(ctx) {
    await deploySharingRules(ctx);
    bootstrapPersonas(ctx, { [INTEGRATION_KEY]: 'warden_operator', [VIEWER_KEY]: 'warden_viewer' });
    await exerciseSharing(ctx);
    const { withPermissionSet } = ctx.lib;
    const primary = withPermissionSet(
      ctx,
      INTEGRATION_KEY,
      INTEGRATION,
      () => {
        const rows = seedLedger(ctx, { name: 'ledger-guard' });
        exerciseGuard(ctx, rows);
        return rows;
      },
      BASE_PERMISSION_SETS,
    );
    ctx.artifact('scenario/ledger.json', primary);
    maintenancePurge(ctx, primary);
    ctx.check(
      'Non-admin Ledger Maintenance user purged the Integration-owned Grant and Run',
      !exists(ctx, 'wdn_Provisioned_Grant__c', primary.grantId) &&
        !exists(ctx, 'wdn_Reconciliation_Run__c', primary.runId),
    );
    ctx.check(
      'Run purge cascaded to its master-detail Item',
      !exists(ctx, 'wdn_Reconciliation_Item__c', primary.itemId),
    );
    ctx.state.remaining = withPermissionSet(
      ctx,
      INTEGRATION_KEY,
      INTEGRATION,
      () => seedLedger(ctx, { name: 'ledger-uninstall' }),
      BASE_PERMISSION_SETS,
    );
  },
  verify(ctx) {
    const { remaining } = ctx.state;
    ctx.runAnonymous(`
      System.assert(FeatureManagement.checkPermission('${MAINTENANCE}'));
      Database.delete(new wdn_Provisioned_Grant__c(Id='${remaining.grantId}'), true, AccessLevel.USER_MODE);
    `);
    ctx.check(
      `${ctx.securityType} System Administrator bypasses the ledger guard`,
      !exists(ctx, 'wdn_Provisioned_Grant__c', remaining.grantId),
    );
    observeUninstall(ctx, remaining);
  },
};

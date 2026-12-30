export const PUBLISHER = 'wdn_Persona_Publisher';
export const INTEGRATION = 'wdn_Integration';
export const MAINTENANCE = 'wdn_Ledger_Maintenance';
export const VIEWER = 'wdn_Base_Viewer';
export const BASE_PERMISSION_SETS = [PUBLISHER, INTEGRATION, MAINTENANCE, VIEWER];

// The shipped Integration permission set grants no Delete on ledger objects, so
// a delete as that user fails on object permissions and never reaches the
// ledger guard. To exercise the guard, delete probes also hold this org-only
// permission set. The harness creates it in the evidence org; it is never
// packaged and grants no Ledger Maintenance, View All or Modify All.
export const DELETE_PROBE = 'Warden_Evidence_Delete_Probe';
export const ASSIGNMENT_CREATE_PROBE = 'Warden_Evidence_Assignment_Create_Probe';
export const PROBE_PERMISSION_SETS = [DELETE_PROBE, ASSIGNMENT_CREATE_PROBE];
const ASSIGNMENT = 'wdn_Persona_Assignment__c';
export const LEDGER_OBJECTS = ['wdn_Reconciliation_Run__c', 'wdn_Reconciliation_Item__c', 'wdn_Provisioned_Grant__c'];

const createRecord = (ctx, sobject, values) =>
  ctx.sfJson(['data', 'create', 'record', '--sobject', sobject, '--values', values]).result.id;

function ensureDeleteProbe(ctx) {
  const { soqlLiteral } = ctx.lib;
  const [existing] = ctx.soql(`SELECT Id FROM PermissionSet WHERE Name = ${soqlLiteral(DELETE_PROBE)}`);
  if (existing) return existing.Id;
  const id = createRecord(ctx, 'PermissionSet', `Name=${DELETE_PROBE} Label='Warden Evidence Delete Probe'`);
  for (const object of LEDGER_OBJECTS) {
    createRecord(
      ctx,
      'ObjectPermissions',
      `ParentId=${id} SobjectType=${object} PermissionsRead=true PermissionsEdit=true PermissionsDelete=true`,
    );
  }
  return id;
}

export function integrationDeletableObjects(ctx) {
  const { soqlLiteral } = ctx.lib;
  return ctx
    .soql(
      `SELECT SobjectType FROM ObjectPermissions WHERE Parent.Name = ${soqlLiteral(INTEGRATION)} AND PermissionsDelete = true AND SobjectType IN (${LEDGER_OBJECTS.map(soqlLiteral).join(', ')})`,
    )
    .map((row) => row.SobjectType);
}

export function withDeleteProbe(ctx, userId, action) {
  return withProbePermission(ctx, userId, ensureDeleteProbe(ctx), action);
}

export function withAssignmentCreateProbe(ctx, userId, action) {
  const { soqlLiteral } = ctx.lib;
  const [existing] = ctx.soql(`SELECT Id FROM PermissionSet WHERE Name = ${soqlLiteral(ASSIGNMENT_CREATE_PROBE)}`);
  let id = existing?.Id;
  if (!id) {
    id = createRecord(
      ctx,
      'PermissionSet',
      `Name=${ASSIGNMENT_CREATE_PROBE} Label='Warden Evidence Assignment Create Probe'`,
    );
    createRecord(
      ctx,
      'ObjectPermissions',
      `ParentId=${id} SobjectType=${ASSIGNMENT} PermissionsRead=true PermissionsEdit=true PermissionsCreate=true`,
    );
    createRecord(
      ctx,
      'FieldPermissions',
      `ParentId=${id} SobjectType=${ASSIGNMENT} Field=${ASSIGNMENT}.wdn_User__c PermissionsRead=true PermissionsEdit=true`,
    );
  }
  return withProbePermission(ctx, userId, id, action);
}

function withProbePermission(ctx, userId, permissionSetId, action) {
  const assignmentId = createRecord(
    ctx,
    'PermissionSetAssignment',
    `AssigneeId=${userId} PermissionSetId=${permissionSetId}`,
  );
  try {
    return action();
  } finally {
    ctx.sfJson(['data', 'delete', 'record', '--sobject', 'PermissionSetAssignment', '--record-id', assignmentId]);
  }
}

export function removeProbePermissionSets(ctx) {
  const { soqlLiteral } = ctx.lib;
  const names = PROBE_PERMISSION_SETS.map(soqlLiteral).join(', ');
  const permissionSets = ctx.soql(`SELECT Id FROM PermissionSet WHERE Name IN (${names})`);
  if (permissionSets.length === 0) return 0;
  const ids = permissionSets.map(({ Id }) => soqlLiteral(Id)).join(', ');
  const assignments = ctx.soql(`SELECT Id FROM PermissionSetAssignment WHERE PermissionSetId IN (${ids})`);
  for (const { Id } of assignments) {
    ctx.sfJson(['data', 'delete', 'record', '--sobject', 'PermissionSetAssignment', '--record-id', Id]);
  }
  for (const { Id } of permissionSets) {
    ctx.sfJson(['data', 'delete', 'record', '--sobject', 'PermissionSet', '--record-id', Id]);
  }
  return permissionSets.length;
}

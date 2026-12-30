import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { readMetadata } from '../../contract.mjs';
import { BASE_PERMISSION_SETS, INTEGRATION, PUBLISHER, removeProbePermissionSets } from './permissions.mjs';

export const READ_WRITE = 'wdn_ReadWrite';
export const READ_ONLY = 'wdn_ReadOnly';
export const PRIVATE_OBJECTS = [
  'wdn_Persona__c',
  'wdn_Persona_Assignment__c',
  'wdn_Provisioned_Grant__c',
  'wdn_Reconciliation_Run__c',
];
const UNPACKAGED = 'sfdx-source/unpackaged';

export function sharingModels(ctx) {
  const objects = PRIVATE_OBJECTS.map(ctx.lib.soqlLiteral).join(', ');
  return ctx.sfJson([
    'data',
    'query',
    '--use-tooling-api',
    '--query',
    `SELECT QualifiedApiName, InternalSharingModel FROM EntityDefinition WHERE QualifiedApiName IN (${objects})`,
  ]).result.records;
}

export async function deploySharingRules(ctx) {
  for (let attempt = 0; ; attempt++) {
    try {
      ctx.sfJson(['project', 'deploy', 'start', '--source-dir', join(ctx.root, UNPACKAGED), '--wait', '10']);
      return;
    } catch (error) {
      const detail = `${error.message} ${JSON.stringify(error.payload ?? error.detail ?? {})}`;
      if (attempt === 5 || !/sharing (?:operation|recalculation).*?in progress/i.test(detail)) throw error;
      await setTimeout(2000);
    }
  }
}

export function groupId(ctx, group) {
  const [record] = ctx.soql(
    `SELECT Id FROM Group WHERE Type = 'Regular' AND DeveloperName = ${ctx.lib.soqlLiteral(group)}`,
  );
  if (!record) throw new Error(`Packaged public group ${group} is missing`);
  return record.Id;
}

function isGroupMember(ctx, group, userId) {
  return ctx.soql(`SELECT Id FROM GroupMember WHERE GroupId = '${group}' AND UserOrGroupId = '${userId}'`).length > 0;
}

export function addGroupMember(ctx, group, userId) {
  const id = groupId(ctx, group);
  if (!isGroupMember(ctx, id, userId)) {
    ctx.sfJson([
      'data',
      'create',
      'record',
      '--sobject',
      'GroupMember',
      '--values',
      `GroupId=${id} UserOrGroupId=${userId}`,
    ]);
  }
}

export function adminIdentity(ctx) {
  const { username } = ctx.sfJson(['org', 'display']).result;
  const [user] = ctx.soql(`SELECT Id FROM User WHERE Username = ${ctx.lib.soqlLiteral(username)}`);
  if (!user) throw new Error('Evidence administrator record is missing');
  return { username, id: user.Id };
}

export async function waitForShares(ctx, targets) {
  for (const [object, id] of targets) {
    const table = object.replace(/__c$/, '__Share');
    const writerGroup = groupId(ctx, READ_WRITE);
    const viewerGroup = groupId(ctx, READ_ONLY);
    for (let attempt = 0; ; attempt++) {
      const rows = ctx.soql(
        `SELECT UserOrGroupId, AccessLevel FROM ${table} WHERE ParentId = '${id}' AND RowCause = 'Rule'`,
      );
      if (
        rows.some((row) => row.UserOrGroupId === writerGroup && row.AccessLevel === 'Edit') &&
        rows.some((row) => row.UserOrGroupId === viewerGroup && row.AccessLevel === 'Read')
      )
        break;
      if (attempt === 15) throw new Error(`Expected owner-rule shares were not calculated for ${object} ${id}`);
      await setTimeout(2000);
    }
  }
}

export async function retrieveOwnerRules(ctx) {
  const directory = mkdtempSync(join(tmpdir(), 'warden-sharing-rules-'));
  try {
    ctx.sfJson([
      'project',
      'retrieve',
      'start',
      '--target-metadata-dir',
      directory,
      '--unzip',
      '--wait',
      '10',
      ...PRIVATE_OBJECTS.flatMap((object) => ['--metadata', `SharingRules:${object}`]),
    ]);
    const files = readdirSync(directory, { recursive: true, withFileTypes: true });
    const rules = {};
    for (const object of PRIVATE_OBJECTS) {
      const file = files.find(({ name }) => name === `${object}.sharingRules`);
      const metadata = file && (await readMetadata(join(file.parentPath, file.name), 'SharingRules'));
      rules[object] = (metadata?.sharingOwnerRules ?? []).map((rule) => ({
        name: rule.fullName?.[0],
        access: rule.accessLevel?.[0],
        from: rule.sharedFrom?.[0]?.group?.[0],
        to: rule.sharedTo?.[0]?.group?.[0],
      }));
    }
    return rules;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

// Teardown prerequisites before uninstalling the package: remove the packaged
// permission-set assignments, empty the persona public groups, delete the
// org-only probe permission sets (and any leftover assignments on them), and
// delete the unpackaged owner-based sharing rules.
export function removePersonaAssignments(ctx) {
  const names = BASE_PERMISSION_SETS.map(ctx.lib.soqlLiteral).join(', ');
  const rows = ctx.soql(
    `SELECT Id FROM PermissionSetAssignment WHERE PermissionSet.IsOwnedByProfile = false AND PermissionSet.Name IN (${names})`,
  );
  for (const { Id } of rows) {
    ctx.sfJson(['data', 'delete', 'record', '--sobject', 'PermissionSetAssignment', '--record-id', Id]);
  }
  return rows.length;
}

export function removePersonaGroupMembers(ctx) {
  let removed = 0;
  for (const group of [READ_WRITE, READ_ONLY]) {
    const id = groupId(ctx, group);
    const rows = ctx.soql(`SELECT Id FROM GroupMember WHERE GroupId = '${id}'`);
    for (const { Id } of rows) {
      ctx.sfJson(['data', 'delete', 'record', '--sobject', 'GroupMember', '--record-id', Id]);
      removed++;
    }
  }
  return removed;
}

export function removeSharingRules(ctx) {
  const directory = mkdtempSync(join(tmpdir(), 'warden-sharing-delete-'));
  try {
    const { sourceApiVersion } = JSON.parse(readFileSync(join(ctx.root, 'sfdx-project.json'), 'utf8'));
    const manifest = join(directory, 'package.xml');
    const destructive = join(directory, 'destructiveChanges.xml');
    const members = PRIVATE_OBJECTS.flatMap((object) => [
      `${object}.wdn_ReadWrite_To_ReadOnly`,
      `${object}.wdn_ReadWrite_To_ReadWrite`,
    ]);
    writeFileSync(
      manifest,
      `<?xml version="1.0" encoding="UTF-8"?>
<Package xmlns="http://soap.sforce.com/2006/04/metadata">
    <version>${sourceApiVersion}</version>
</Package>
`,
    );
    writeFileSync(
      destructive,
      `<?xml version="1.0" encoding="UTF-8"?>
<Package xmlns="http://soap.sforce.com/2006/04/metadata">
    <types>
        <members>${members.join('</members>\n        <members>')}</members>
        <name>SharingOwnerRule</name>
    </types>
    <version>${sourceApiVersion}</version>
</Package>
`,
    );
    ctx.sfJson([
      'project',
      'deploy',
      'start',
      '--manifest',
      manifest,
      '--pre-destructive-changes',
      destructive,
      '--wait',
      '10',
      '--concise',
    ]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

export function teardownPersonaSharing(ctx) {
  const assignments = removePersonaAssignments(ctx);
  const groupMembers = removePersonaGroupMembers(ctx);
  const probePermissionSets = removeProbePermissionSets(ctx);
  removeSharingRules(ctx);
  return { assignments, groupMembers, probePermissionSets };
}

// Provision fixture users through the shipped personas. Restore their
// permission sets so the scenario can still isolate each permission set.
export function bootstrapPersonas(ctx, identities) {
  const { id: adminId, username } = adminIdentity(ctx);
  addGroupMember(ctx, READ_WRITE, adminId);
  const personaPath = join(ctx.root, 'personas/warden-base.personas.json');
  const { personas } = JSON.parse(readFileSync(personaPath, 'utf8'));
  const users = Object.entries(identities).map(([key, persona]) => ({
    Username: ctx.user(key),
    personas: [persona],
  }));
  const assignments = (usernames) =>
    ctx.soql(
      `SELECT Id, Assignee.Username, PermissionSet.Name FROM PermissionSetAssignment WHERE Assignee.Username IN (${usernames.map(ctx.lib.soqlLiteral).join(', ')}) AND PermissionSet.Name IN (${BASE_PERMISSION_SETS.map(ctx.lib.soqlLiteral).join(', ')})`,
    );
  const adminSets = assignments([username]);
  const fixtureNames = users.map((user) => user.Username);
  const previous = new Set(assignments(fixtureNames).map(({ Id }) => Id));
  const directory = mkdtempSync(join(tmpdir(), 'warden-sharing-bootstrap-'));
  try {
    for (const name of [INTEGRATION, PUBLISHER]) {
      if (!adminSets.some((row) => row.PermissionSet.Name === name)) {
        ctx.sfJson(['org', 'assign', 'permset', '--name', name]);
      }
    }
    const input = join(directory, 'users.json');
    writeFileSync(input, JSON.stringify({ users }), { mode: 0o600 });
    ctx.sfJson(['warden', 'persona', 'import', '--input', personaPath]);
    ctx.sfJson([
      'warden',
      'provision',
      '--users-def',
      input,
      '--external-id',
      'Username',
      '--persona-source',
      'org',
      '--no-prompt',
    ]);
    const granted = assignments(fixtureNames);
    for (const user of users) {
      const [persona] = user.personas;
      const {
        permissionSets: [permissionSet],
        publicGroups: [group],
      } = personas[persona];
      const [record] = ctx.soql(`SELECT Id FROM User WHERE Username = ${ctx.lib.soqlLiteral(user.Username)}`);
      const assigned = granted.some(
        (row) => row.Assignee.Username === user.Username && row.PermissionSet.Name === permissionSet,
      );
      ctx.check(
        `Bootstrap assigned ${persona}`,
        assigned && !!record && isGroupMember(ctx, groupId(ctx, group), record.Id),
      );
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
    for (const { Id } of assignments(fixtureNames)) {
      if (!previous.has(Id))
        ctx.sfJson(['data', 'delete', 'record', '--sobject', 'PermissionSetAssignment', '--record-id', Id]);
    }
  }
}

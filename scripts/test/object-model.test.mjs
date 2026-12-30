import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import {
  assertUnpromotedVersion,
  generateContract,
  metadataRoot,
  objectRoot,
  permissionRoot,
  readMetadata,
} from '../contract.mjs';

const expectedFields = {
  wdn_Persona__c: 'Api_Name Active',
  wdn_Persona_Component__c: 'Persona Type Reference Component_Key',
  wdn_Persona_Assignment__c: 'User Persona Status Revoked_On Revoked_By Revoked_By_Run Assignment_Key',
  wdn_Provisioned_Grant__c:
    'User Type Target_Id Target_Label Target_Api_Name Granted_On Granted_By_Run Revoked_On Revoked_By_Run Persona_Assignment Persona',
  wdn_Reconciliation_Run__c:
    'Mode Scope Planned_Count Applied_Count Error_Count Unmanaged_Count Status Source_System Cli_Version Invoking_User Ci_Job Definition_Path Definition_Sha',
  wdn_Reconciliation_Item__c: 'Reconciliation_Run User_Key User_Id Category Action Status Detail Error',
};

const expectedRelatedLists = {
  wdn_Persona__c: [
    'wdn_Persona_Component__c.wdn_Persona__c',
    'wdn_Persona_Assignment__c.wdn_Persona__c',
    'wdn_Provisioned_Grant__c.wdn_Persona__c',
  ],
  wdn_Persona_Assignment__c: ['wdn_Provisioned_Grant__c.wdn_Persona_Assignment__c'],
  wdn_Provisioned_Grant__c: ['RelatedEntityHistoryList'],
  wdn_Reconciliation_Run__c: [
    'wdn_Reconciliation_Item__c.wdn_Reconciliation_Run__c',
    'wdn_Provisioned_Grant__c.wdn_Granted_By_Run__c',
    'wdn_Provisioned_Grant__c.wdn_Revoked_By_Run__c',
    'wdn_Persona_Assignment__c.wdn_Revoked_By_Run__c',
  ],
};

const validationRequiredFields = async (object) => {
  const directory = join(objectRoot, object, 'validationRules');
  if (!existsSync(directory)) return [];
  const fields = [];
  for (const file of readdirSync(directory).filter((name) => name.endsWith('.validationRule-meta.xml'))) {
    const rule = await readMetadata(join(directory, file), 'ValidationRule');
    const match = rule.errorConditionFormula[0].trim().match(/^ISBLANK\((\w+)\)$/);
    if (rule.active[0] === 'true' && match) fields.push(match[1]);
  }
  return fields;
};

test('the checked-in contract describes the six base objects and their fields', async () => {
  const contract = JSON.parse(readFileSync(new URL('../../contract.json', import.meta.url), 'utf8'));
  assert.deepEqual(contract, await generateContract());
  assert.deepEqual(Object.keys(contract.objects).sort(), Object.keys(expectedFields).sort());

  for (const [object, expected] of Object.entries(expectedFields)) {
    const fieldNames = expected.split(' ').map((name) => `wdn_${name}__c`);
    const directory = join(objectRoot, object, 'fields');
    assert.deepEqual(readdirSync(directory).sort(), fieldNames.map((name) => name + '.field-meta.xml').sort());
    assert.deepEqual(Object.keys(contract.objects[object].fields).sort(), ['Name', ...fieldNames.sort()]);
  }
  assert.equal(
    contract.objects.wdn_Reconciliation_Run__c.childRelationships.wdn_ReconciliationItems__r,
    'wdn_Reconciliation_Item__c',
  );
  assert.equal(contract.objects.wdn_Persona__c.childRelationships.Provisioned_Grants__r, 'wdn_Provisioned_Grant__c');

  const runModes = contract.objects.wdn_Reconciliation_Run__c.fields.wdn_Mode__c.values;
  assert.equal(runModes.length, 5);
  assert(runModes.includes('Drift') && runModes.includes('Revoke Preview'));
  assert.deepEqual(contract.objects.wdn_Reconciliation_Run__c.fields.wdn_Status__c, {
    type: 'Picklist',
    required: false,
    readOnly: false,
    restrictedPicklist: false,
    values: ['Applied', 'Aborted'],
  });
  const itemStatuses = contract.objects.wdn_Reconciliation_Item__c.fields.wdn_Status__c.values;
  assert.equal(itemStatuses.length, 6);
  assert(itemStatuses.includes('Kept') && itemStatuses.includes('Skipped'));
});

test('the package version is not already promoted', () => {
  const project = JSON.parse(readFileSync(new URL('../../sfdx-project.json', import.meta.url), 'utf8'));
  const { versionNumber } = project.packageDirectories.find((dir) => dir.default);
  const version = versionNumber.split('.').slice(0, 3).join('.');
  const releases = readFileSync(new URL('../../docs/releases.md', import.meta.url), 'utf8');
  assertUnpromotedVersion(version, releases);
  assert.throws(
    () => assertUnpromotedVersion('0.3.0', releases),
    /Package version 0\.3\.0 is already promoted in docs\/releases\.md/,
  );
  const fixture = '| 0.9.0 (build 0.9.0.1) | `04t` | 2026-12-26 | [v0.9.0] | [Catalog] |\n';
  assert.throws(
    () => assertUnpromotedVersion('0.9.0', fixture),
    /Package version 0\.9\.0 is already promoted in docs\/releases\.md/,
  );
  assertUnpromotedVersion('0.4.0', fixture);
});

test('Component and Grant have the same restricted target types', async () => {
  const { objects } = await generateContract();
  const types = ['Permission Set', 'Permission Set Group', 'Public Group', 'Queue'];
  for (const object of ['wdn_Persona_Component__c', 'wdn_Provisioned_Grant__c']) {
    const metadata = await readMetadata(
      join(objectRoot, object, 'fields', 'wdn_Type__c.field-meta.xml'),
      'CustomField',
    );
    assert.deepEqual(metadata.valueSet[0].restricted, ['true'], object);
    assert.deepEqual(
      objects[object].fields.wdn_Type__c,
      { type: 'Picklist', required: true, readOnly: false, restrictedPicklist: true, values: types },
      object,
    );
  }
});

test('standalone objects share group-owned records through unpackaged owner rules', async () => {
  const project = JSON.parse(readFileSync(new URL('../../sfdx-project.json', import.meta.url), 'utf8'));
  const unpackaged = 'sfdx-source/unpackaged';
  assert.deepEqual(
    project.packageDirectories.find(({ path }) => path === unpackaged),
    {
      path: unpackaged,
      default: false,
    },
  );
  const writers = 'wdn_ReadWrite';
  const readers = 'wdn_ReadOnly';
  for (const group of [writers, readers]) {
    const metadata = await readMetadata(join(metadataRoot, 'groups', `${group}.group-meta.xml`), 'Group');
    assert.deepEqual(metadata.doesIncludeBosses, ['false']);
  }
  assert.equal(existsSync(join(metadataRoot, 'sharingRules')), false);
  for (const object of Object.keys(expectedFields)) {
    const metadata = await readMetadata(join(objectRoot, object, `${object}.object-meta.xml`), 'CustomObject');
    const child = ['wdn_Reconciliation_Item__c', 'wdn_Persona_Component__c'].includes(object);
    assert.deepEqual(metadata.sharingModel, [child ? 'ControlledByParent' : 'Private'], object);
    assert.ok(!metadata.externalSharingModel || metadata.externalSharingModel[0] === metadata.sharingModel[0]);
    const path = new URL(`../../${unpackaged}/main/sharingRules/${object}.sharingRules-meta.xml`, import.meta.url);
    if (child) {
      assert.equal(existsSync(path), false);
      continue;
    }
    const rules = await readMetadata(path, 'SharingRules');
    assert.equal(rules.sharingCriteriaRules, undefined);
    assert.deepEqual(
      rules.sharingOwnerRules.map((rule) => [
        rule.fullName[0],
        rule.sharedFrom[0].group[0],
        rule.sharedTo[0].group[0],
        rule.accessLevel[0],
      ]),
      [
        ['wdn_ReadWrite_To_ReadOnly', writers, readers, 'Read'],
        ['wdn_ReadWrite_To_ReadWrite', writers, writers, 'Edit'],
      ],
      object,
    );
  }
  const { personas } = JSON.parse(
    readFileSync(new URL('../../personas/warden-base.personas.json', import.meta.url), 'utf8'),
  );
  const expected = {
    warden_operator: ['wdn_Integration', writers],
    warden_publisher: ['wdn_Persona_Publisher', writers],
    warden_viewer: ['wdn_Base_Viewer', readers],
    warden_ledger_maintenance: ['wdn_Ledger_Maintenance', writers],
  };
  assert.deepEqual(Object.keys(personas).sort(), Object.keys(expected).sort());
  for (const [persona, [permissionSet, group]] of Object.entries(expected)) {
    assert.deepEqual(personas[persona], {
      permissionSetMode: 'additive',
      permissionSets: [permissionSet],
      publicGroupMode: 'additive',
      publicGroups: [group],
    });
  }
});

test('Item Category is restricted and Action is unrestricted, with documented values', async () => {
  const { objects } = await generateContract();
  const object = 'wdn_Reconciliation_Item__c';
  const fields = objects[object].fields;
  for (const [field, restricted] of [
    ['wdn_Category__c', 'true'],
    ['wdn_Action__c', 'false'],
  ]) {
    const metadata = await readMetadata(join(objectRoot, object, 'fields', field + '.field-meta.xml'), 'CustomField');
    assert.deepEqual(metadata.valueSet[0].restricted, [restricted], field);
    assert.equal(fields[field].type, 'Picklist', field);
    assert.equal(fields[field].restrictedPicklist, restricted === 'true');
  }
  const categories = [
    'Permission Set',
    'Permission Set Group',
    'Public Group',
    'Queue',
    'User',
    'Related',
    'Persona Assignment',
    'Permission Set License',
  ];
  assert.deepEqual(fields.wdn_Category__c.values, categories);
  const development = readFileSync(new URL('../../docs/development.md', import.meta.url), 'utf8');
  const categoryTable = development.split('| Category ', 2)[1]?.split('\n\n', 1)[0] ?? '';
  const documentedCategories = Array.from(categoryTable.matchAll(/^\| `([A-Za-z ]+)` +\|/gm), ([, value]) => value);
  assert.deepEqual(documentedCategories, categories);
  const actionTable = development.split('| Action ', 2)[1]?.split('\n\n', 1)[0] ?? '';
  const documentedActions = Array.from(actionTable.matchAll(/^\| `([A-Za-z]+)` +\|/gm), ([, value]) => value);
  assert.deepEqual(fields.wdn_Action__c.values, documentedActions);
  assert.equal(new Set(documentedActions).size, documentedActions.length);
  for (const action of ['assignedPermissionSet', 'related', 'wouldAssign', 'Freeze', 'revokeAssignment']) {
    assert(documentedActions.includes(action), action);
  }
});

test('the contract records writer constraints from fields and validation rules', async () => {
  const { objects } = await generateContract();
  for (const [object, field] of [
    ['wdn_Persona_Assignment__c', 'wdn_User__c'],
    ['wdn_Persona_Component__c', 'wdn_Reference__c'],
    ['wdn_Provisioned_Grant__c', 'wdn_Target_Id__c'],
    ['wdn_Reconciliation_Run__c', 'wdn_Applied_Count__c'],
  ]) {
    const { required, readOnly } = objects[object].fields[field];
    assert.equal(typeof required, 'boolean', `${object}.${field}.required`);
    assert.equal(typeof readOnly, 'boolean', `${object}.${field}.readOnly`);
  }
  assert.deepEqual(objects.wdn_Persona_Component__c.fields.wdn_Reference__c, {
    type: 'Text',
    required: true,
    readOnly: false,
    length: 255,
  });
  assert.deepEqual(objects.wdn_Provisioned_Grant__c.fields.wdn_Target_Id__c, {
    type: 'Text',
    required: true,
    readOnly: false,
    length: 18,
  });
  for (const [object, field] of [
    ['wdn_Persona__c', 'wdn_Api_Name__c'],
    ['wdn_Persona_Assignment__c', 'wdn_Assignment_Key__c'],
    ['wdn_Persona_Component__c', 'wdn_Component_Key__c'],
  ]) {
    assert.equal(objects[object].fields[field].length, 255);
    assert.equal(objects[object].fields[field].unique, true, `${object}.${field}`);
  }
  for (const [object, field] of [
    ['wdn_Persona_Assignment__c', 'wdn_Assignment_Key__c'],
    ['wdn_Persona_Component__c', 'wdn_Component_Key__c'],
  ]) {
    assert.equal(objects[object].fields[field].caseSensitive, false);
  }
  const restricted = [];
  for (const [object, fields] of Object.entries(objects)) {
    for (const [field, info] of Object.entries(fields.fields)) {
      if (info.type !== 'Picklist') continue;
      assert.equal(typeof info.restrictedPicklist, 'boolean', `${object}.${field}`);
      if (info.restrictedPicklist) restricted.push(`${object}.${field}`);
    }
  }
  assert.deepEqual(restricted.sort(), [
    'wdn_Persona_Component__c.wdn_Type__c',
    'wdn_Provisioned_Grant__c.wdn_Type__c',
    'wdn_Reconciliation_Item__c.wdn_Category__c',
  ]);
  assert.deepEqual(objects.wdn_Reconciliation_Run__c.validationRules.wdn_Counts_Non_Negative, {
    active: true,
    fields: ['wdn_Planned_Count__c', 'wdn_Applied_Count__c', 'wdn_Error_Count__c', 'wdn_Unmanaged_Count__c'],
    errorConditionFormula:
      'OR(AND(NOT(ISBLANK(wdn_Planned_Count__c)),wdn_Planned_Count__c<0),' +
      'AND(NOT(ISBLANK(wdn_Applied_Count__c)),wdn_Applied_Count__c<0),' +
      'AND(NOT(ISBLANK(wdn_Error_Count__c)),wdn_Error_Count__c<0),' +
      'AND(NOT(ISBLANK(wdn_Unmanaged_Count__c)),wdn_Unmanaged_Count__c<0))',
  });
});

test('the contract marks the writer constraints Salesforce applies to parents and names', async () => {
  const { objects } = await generateContract();
  for (const [object, field] of [
    ['wdn_Persona_Component__c', 'wdn_Persona__c'],
    ['wdn_Reconciliation_Item__c', 'wdn_Reconciliation_Run__c'],
  ]) {
    const { required, readOnly } = objects[object].fields[field];
    assert.deepEqual({ required, readOnly }, { required: true, readOnly: true }, `${object}.${field}`);
  }
  assert.deepEqual(objects.wdn_Persona__c.fields.Name, { type: 'Text', required: false, readOnly: false });
  assert.equal(objects.wdn_Persona__c.fields.wdn_Active__c.required, false);
});

test('the Run count validation is active for each snapshot field', async () => {
  const path = join(
    objectRoot,
    'wdn_Reconciliation_Run__c',
    'validationRules',
    'wdn_Counts_Non_Negative.validationRule-meta.xml',
  );
  const rule = await readMetadata(path, 'ValidationRule');
  assert.deepEqual(rule.active, ['true']);
  const conditions = ['Planned', 'Applied', 'Error', 'Unmanaged'].map((count) => {
    const field = `wdn_${count}_Count__c`;
    return `AND(NOT(ISBLANK(${field})),${field}<0)`;
  });
  const formula = `OR(${conditions.join(',')})`;
  assert.equal(rule.errorConditionFormula[0].replace(/\s+/g, ''), formula);
  const { objects } = await generateContract();
  assert.deepEqual(objects.wdn_Reconciliation_Run__c.validationRules.wdn_Counts_Non_Negative, {
    active: true,
    fields: ['wdn_Planned_Count__c', 'wdn_Applied_Count__c', 'wdn_Error_Count__c', 'wdn_Unmanaged_Count__c'],
    errorConditionFormula: formula,
  });
});

test('base source contains no extension-only names', () => {
  const extensionOnly =
    /\bwdn_(?:Description__c|Requestable__c|Approver_Group__c|Approve_In_Order__c|Resolved_Id__c|Resolution_Status__c|Access_Request\w*|Source__c|Justification__c|Last_Reconciled__c|Provenance__c|Applied_On__c|Backfill_Count__c|Bookkeeping_Status__c|Last_Error__c|Freeze__c|Deactivate__c|Revoke_Kind__c|Record_Id__c|Request_Decision\w*|Persona_Approval_Stage\w*|ReconcilerService|PersonaComponentTriggerHandler|AppFactory|Admin)\b/;
  const base = join(metadataRoot, '..');
  for (const entry of readdirSync(base, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = join(entry.parentPath, entry.name);
    assert.doesNotMatch(file, extensionOnly);
    assert.doesNotMatch(readFileSync(file, 'utf8'), extensionOnly, file);
  }
  // Target_Id exists on Grant. Its extension-only use is on Item.
  const itemTarget = /\bwdn_Reconciliation_Item__(?:c|r)\.wdn_Target_Id__c\b/;
  for (const entry of readdirSync(base, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) assert.doesNotMatch(readFileSync(join(entry.parentPath, entry.name), 'utf8'), itemTarget);
  }
});

test('shipped permission sets do not enable broad system permissions', async () => {
  const broadPermissions = new Set(['ModifyAllData', 'ViewAllData', 'ModifyMetadata', 'CustomizeApplication']);
  const source = new URL('../../sfdx-source/', import.meta.url);
  for (const entry of readdirSync(source, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.permissionset-meta.xml')) {
      continue;
    }
    const permissionSet = await readMetadata(join(entry.parentPath, entry.name), 'PermissionSet');
    for (const permission of permissionSet.userPermissions ?? []) {
      const [name] = permission.name;
      const enabled = permission.enabled[0] === 'true' || permission.enabled[0] === '1';
      assert(!(enabled && broadPermissions.has(name)), `${entry.name} enables ${name}`);
    }
  }
});

test('persona business keys are case-insensitive unique external IDs exposed read-only', async () => {
  const { objects, permissionSets } = await generateContract();
  for (const [object, field] of [
    ['wdn_Persona_Assignment__c', 'wdn_Assignment_Key__c'],
    ['wdn_Persona_Component__c', 'wdn_Component_Key__c'],
  ]) {
    const metadata = await readMetadata(join(objectRoot, object, 'fields', field + '.field-meta.xml'), 'CustomField');
    assert.deepEqual(metadata.type, ['Text']);
    assert.deepEqual(metadata.length, ['255']);
    assert.deepEqual(metadata.unique, ['true']);
    assert.deepEqual(metadata.externalId, ['true']);
    assert.deepEqual(metadata.caseSensitive, ['false']);
    assert.deepEqual(metadata.required, ['false']);
    assert.equal(objects[object].fields[field].readOnly, false);
    assert.equal(objects[object].fields[field].externalId, true);
    assert.equal(objects[object].fields[field].readOnlyByPermissionSet, true);

    for (const [name, access] of Object.entries(permissionSets)) {
      const permissions = await readMetadata(join(permissionRoot, name + '.permissionset-meta.xml'), 'PermissionSet');
      const grants = (permissions.fieldPermissions ?? []).filter(({ field: [path] }) => path === `${object}.${field}`);
      assert.equal(grants.length, access[object]?.includes('R') ? 1 : 0, name);
      for (const grant of grants) {
        assert.deepEqual(grant.editable, ['false'], name);
        assert.deepEqual(grant.readable, ['true'], name);
      }
    }

    const layout = join(
      metadataRoot,
      'ui/layouts',
      `${object}-Persona ${object === 'wdn_Persona_Assignment__c' ? 'Assignment' : 'Component'} Layout.layout-meta.xml`,
    );
    const { layoutSections } = await readMetadata(layout, 'Layout');
    const items = layoutSections.flatMap((section) =>
      section.layoutColumns.flatMap((column) => column.layoutItems ?? []),
    );
    assert.deepEqual(items.find((item) => item.field?.[0] === field)?.behavior, ['Readonly']);
  }
  assert.equal(objects.wdn_Persona__c.fields.wdn_Api_Name__c.readOnlyByPermissionSet, undefined);
  const marked = Object.entries(objects).flatMap(([object, { fields }]) =>
    Object.entries(fields)
      .filter(([, info]) => info.readOnlyByPermissionSet)
      .map(([field]) => `${object}.${field}`)
      .sort(),
  );
  assert.deepEqual(marked.sort(), [
    'wdn_Persona_Assignment__c.wdn_Assignment_Key__c',
    'wdn_Persona_Component__c.wdn_Component_Key__c',
  ]);
});

test('the four permission sets grant valid fields and the expected object access', async () => {
  const { objects, permissionSets } = await generateContract();
  const { wdn_Integration, wdn_Persona_Publisher, wdn_Ledger_Maintenance, wdn_Base_Viewer } = permissionSets;
  assert.equal(Object.keys(permissionSets).length, 4);
  assert.deepEqual(wdn_Integration, {
    wdn_Persona__c: 'R',
    wdn_Persona_Component__c: 'R',
    wdn_Persona_Assignment__c: 'RE',
    wdn_Provisioned_Grant__c: 'CRE',
    wdn_Reconciliation_Run__c: 'CRE',
    wdn_Reconciliation_Item__c: 'CRE',
  });
  assert.deepEqual(wdn_Persona_Publisher, { wdn_Persona__c: 'CRE', wdn_Persona_Component__c: 'CRED' });
  assert.deepEqual(wdn_Ledger_Maintenance, {
    wdn_Provisioned_Grant__c: 'CRED',
    wdn_Reconciliation_Run__c: 'CRED',
    wdn_Reconciliation_Item__c: 'CRED',
  });
  assert.deepEqual(wdn_Base_Viewer, Object.fromEntries(Object.keys(objects).map((object) => [object, 'R'])));

  for (const [name, access] of Object.entries(permissionSets)) {
    const permission = await readMetadata(join(permissionRoot, name + '.permissionset-meta.xml'), 'PermissionSet');
    const modifyAll = (permission.objectPermissions ?? [])
      .filter(({ modifyAllRecords }) => modifyAllRecords?.[0] === 'true')
      .map(({ object }) => object[0])
      .sort();
    assert.deepEqual(
      modifyAll,
      name === 'wdn_Ledger_Maintenance' ? Object.keys(wdn_Ledger_Maintenance).sort() : [],
      name,
    );
    for (const fieldPermission of permission.fieldPermissions ?? []) {
      const [object, field] = fieldPermission.field[0].split('.');
      assert(Object.hasOwn(objects[object]?.fields ?? {}, field), `${name}: ${object}.${field}`);
      // Salesforce forbids field permissions on required and master-detail fields.
      assert(!objects[object].fields[field].required, `${name}: ${object}.${field} is required`);
      assert(access[object]?.includes('R'));
      if (fieldPermission.editable[0] === 'true') assert(access[object].includes('E'));
    }
  }
});

test('Run status has no default and each Run reader or writer can access it', async () => {
  const field = await readMetadata(
    join(objectRoot, 'wdn_Reconciliation_Run__c', 'fields/wdn_Status__c.field-meta.xml'),
    'CustomField',
  );
  const values = field.valueSet[0].valueSetDefinition[0].value;
  assert(values.every((value) => value.default[0] === 'false'));

  for (const [name, editable] of [
    ['wdn_Base_Viewer', 'false'],
    ['wdn_Integration', 'true'],
    ['wdn_Ledger_Maintenance', 'true'],
  ]) {
    const permissions = await readMetadata(join(permissionRoot, name + '.permissionset-meta.xml'), 'PermissionSet');
    const grants = permissions.fieldPermissions.filter(
      ({ field: [path] }) => path === 'wdn_Reconciliation_Run__c.wdn_Status__c',
    );
    assert.equal(grants.length, 1, name);
    assert.deepEqual(grants[0].readable, ['true'], name);
    assert.deepEqual(grants[0].editable, [editable], name);
  }
});

test('base layouts show all fields, system information and the expected related lists with unique titles', async () => {
  const layouts = join(metadataRoot, 'ui/layouts');
  const files = readdirSync(layouts).filter((name) => name.endsWith('.layout-meta.xml'));
  assert.deepEqual(files.map((file) => file.split('-')[0]).sort(), Object.keys(expectedFields).sort());

  const ledgerObjects = new Set([
    'wdn_Provisioned_Grant__c',
    'wdn_Reconciliation_Run__c',
    'wdn_Reconciliation_Item__c',
  ]);
  for (const file of files) {
    const layout = await readMetadata(join(layouts, file), 'Layout');
    const [object] = file.split('-');
    const items = layout.layoutSections.flatMap((section) =>
      section.layoutColumns.flatMap((column) => column.layoutItems ?? []),
    );
    const fields = join(objectRoot, object, 'fields');
    const required = new Set();
    for (const fieldFile of readdirSync(fields).filter((name) => name.endsWith('.field-meta.xml'))) {
      const metadata = await readMetadata(join(fields, fieldFile), 'CustomField');
      const [field] = metadata.fullName;
      assert(
        items.some((item) => item.field?.[0] === field),
        `${file} is missing ${field}`,
      );
      if (metadata.required?.[0] === 'true' || metadata.type[0] === 'MasterDetail') required.add(field);
    }
    // A lookup to User can't be required in package metadata, so an ISBLANK validation rule enforces it.
    for (const field of await validationRequiredFields(object)) required.add(field);

    const system = layout.layoutSections.find((section) => section.label?.[0] === 'System Information');
    assert(system, `${file} is missing System Information`);
    assert.equal(system.detailHeading?.[0], 'true', file);
    assert.equal(system.editHeading?.[0], 'false', file);
    const auditFields = system.layoutColumns.flatMap((column) => column.layoutItems ?? []);
    for (const field of ['CreatedById', 'LastModifiedById']) {
      assert.equal(
        auditFields.find((item) => item.field?.[0] === field)?.behavior?.[0],
        'Readonly',
        `${file}: ${field}`,
      );
    }

    const relatedLists = new Map((layout.relatedLists ?? []).map((list) => [list.relatedList[0], list]));
    for (const name of expectedRelatedLists[object] ?? []) {
      assert(relatedLists.has(name), `${file} is missing ${name}`);
      if (name !== 'RelatedEntityHistoryList') {
        assert.equal(relatedLists.get(name).fields?.[0], 'NAME', `${file}: ${name} should start with NAME`);
      }
    }

    const relatedListTitles = new Map();
    for (const list of layout.relatedLists ?? []) {
      const [name] = list.relatedList;
      const [childObject, field] = name.split('.');
      if (!field) continue; // Standard lists such as field history have no relationship field.

      const fieldPath = join(objectRoot, childObject, 'fields', field + '.field-meta.xml');
      const metadata = await readMetadata(fieldPath, 'CustomField');
      const title = metadata.relationshipLabel?.[0];
      assert(title, `${file}: ${name} is missing a relationship label`);
      assert(!relatedListTitles.has(title), `${file}: ${relatedListTitles.get(title)} and ${name} both use "${title}"`);
      relatedListTitles.set(title, name);
    }

    for (const item of items) {
      const field = item.field?.[0];
      const behavior = item.behavior?.[0];
      if (ledgerObjects.has(object) && field) {
        assert.equal(behavior, required.has(field) ? 'Required' : 'Readonly', `${file}: ${field}`);
      }
      if (behavior === 'Required' && field !== 'Name') {
        assert(required.has(field), `${file}: ${field} is Required on the layout but optional in metadata`);
      }
    }
    if (ledgerObjects.has(object)) {
      assert.equal(layout.excludeButtons, undefined, `${file} should keep its standard buttons`);
    }
  }
});

test('all Apex metadata uses the project API version', async () => {
  const { sourceApiVersion } = JSON.parse(readFileSync(new URL('../../sfdx-project.json', import.meta.url), 'utf8'));
  const base = join(metadataRoot, '..');
  for (const entry of readdirSync(base, { recursive: true, withFileTypes: true })) {
    const match = entry.name.match(/\.(cls|trigger)-meta\.xml$/);
    if (!entry.isFile() || !match) continue;
    const metadata = await readMetadata(
      join(entry.parentPath, entry.name),
      match[1] === 'cls' ? 'ApexClass' : 'ApexTrigger',
    );
    assert.equal(metadata.apiVersion[0], sourceApiVersion, entry.name);
  }
});

test('new grant Persona lookup restricts deletion and stays inside the history tracking limit', async () => {
  const grant = join(objectRoot, 'wdn_Provisioned_Grant__c');
  const lookup = await readMetadata(join(grant, 'fields/wdn_Persona__c.field-meta.xml'), 'CustomField');
  assert.equal(lookup.referenceTo[0], 'wdn_Persona__c');
  assert.equal(lookup.deleteConstraint[0], 'Restrict');
  assert.equal(lookup.required[0], 'false');
  assert.equal(lookup.trackHistory[0], 'true');
  const tracked = await Promise.all(
    readdirSync(join(grant, 'fields')).map((file) => readMetadata(join(grant, 'fields', file), 'CustomField')),
  );
  assert(tracked.filter((field) => field.trackHistory?.[0] === 'true').length <= 20);
});

test('lookups to User never use Restrict or Cascade, which packaging rejects', async () => {
  for (const entry of readdirSync(objectRoot, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.field-meta.xml')) continue;
    const field = await readMetadata(join(entry.parentPath, entry.name), 'CustomField');
    if (field.type?.[0] !== 'Lookup' || field.referenceTo?.[0] !== 'User') continue;
    assert(
      !['Restrict', 'Cascade'].includes(field.deleteConstraint?.[0]),
      `${entry.name}: a User lookup cannot use ${field.deleteConstraint?.[0]}`,
    );
  }
});

test('the User lookups stay optional in metadata and an active validation rule requires them', async () => {
  for (const object of ['wdn_Persona_Assignment__c', 'wdn_Provisioned_Grant__c']) {
    const field = await readMetadata(join(objectRoot, object, 'fields/wdn_User__c.field-meta.xml'), 'CustomField');
    assert.equal(field.required[0], 'false', object);
    assert.deepEqual(await validationRequiredFields(object), ['wdn_User__c'], object);
  }
});

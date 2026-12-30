import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import smoke from '../scenarios/install-smoke.mjs';
import upgrade from '../scenarios/install-upgrade.mjs';
import ledgerLifecycle, { exerciseGuard, exerciseSharing, maintenancePurge } from '../scenarios/ledger-lifecycle.mjs';
import uninstallRemoval from '../scenarios/uninstall-removal.mjs';
import security from '../scenarios/install-security.mjs';
import { contractCheck, readContract } from '../lib/contract.mjs';
import extendContext from '../lib/context.mjs';
import config from '../../../evidence.config.mjs';
import { testIdentities } from '../lib/fixtures.mjs';
import {
  ASSIGNMENT_CREATE_PROBE,
  BASE_PERMISSION_SETS,
  DELETE_PROBE,
  INTEGRATION,
  LEDGER_OBJECTS,
  MAINTENANCE,
  PUBLISHER,
  VIEWER,
} from '../lib/permissions.mjs';
import { PRIVATE_OBJECTS, READ_ONLY, READ_WRITE, teardownPersonaSharing } from '../lib/sharing.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const contract = readContract(root);
const packageId = '04tfj000000mt2DAAQ';
const upgradeFrom = '04tfj000000mpEjAAI';
const personaId = 'a00000000000001AAA';
const assignmentId = 'a01000000000001AAA';
const runId = 'a02000000000001AAA';
const itemId = 'a03000000000001AAA';
const grantId = 'a04000000000001AAA';
const userId = '005000000000001AAA';
const orgId = '00D000000000001AAA';

class SfError extends Error {
  constructor(payload) {
    super(payload.message);
    this.payload = payload;
  }
}

function context(securityType = 'AdminsOnly') {
  const artifacts = new Map();
  const checks = [];
  const metrics = {};
  const ctx = {
    root,
    lib: {
      SfError,
      soqlLiteral: (value) => "'" + value + "'",
      usernameFor: test.mock.fn((key) => key + '@example.test'),
      samePackage: (left, right) => left?.slice(0, 15) === right.slice(0, 15),
      installedVersion(ctx, { name }) {
        const row = ctx
          .sfJson(['package', 'installed', 'list'])
          .result.find((entry) => entry.SubscriberPackageName === name);
        return row ? { packageId: row.SubscriberPackageVersionId, version: row.SubscriberPackageVersionNumber } : null;
      },
      installPackage: test.mock.fn(),
      withPermissionSet: test.mock.fn((_ctx, _key, _set, action) => action()),
    },
    packageVersion: test.mock.fn(),
    packageId,
    upgradeFrom,
    securityType,
    state: {},
    orgInfo: { id: orgId },
    metrics,
    artifact: (name, value) => artifacts.set(name, value),
    check: (name, passed, detail) => checks.push({ name, passed, detail }),
    block: (name, detail) => checks.push({ name, outcome: 'blocked', detail }),
    metric: (name, value) => {
      metrics[name] = value;
    },
    user: (key) => (key === 'base-integration' ? 'operator@example.test' : undefined),
  };
  Object.assign(ctx, extendContext(ctx, { scenario: smoke, options: {}, config, cliVersion: config.evidenceCli }));
  return { artifacts, checks, ctx, metrics };
}

function installed(id) {
  return {
    result: [
      { SubscriberPackageName: 'Other', SubscriberPackageVersionId: 'other' },
      {
        SubscriberPackageName: 'warden-base',
        SubscriberPackageVersionId: id,
        SubscriberPackageVersionNumber: '0.1.0.2',
      },
    ],
  };
}

test('only install-upgrade requires a new scratch org, and the release run groups the four fresh scenarios together', () => {
  const { ctx } = context();
  const options = { org: 'disposable' };
  const scenarios = [smoke, upgrade, ledgerLifecycle, uninstallRemoval, security];
  assert.deepEqual(
    config.release.requiredScenarios,
    scenarios.map(({ name }) => name),
  );
  assert.deepEqual(config.release.scenarioGroups, [
    ['install-security', 'install-smoke', 'ledger-lifecycle', 'uninstall-removal'],
    ['install-upgrade'],
  ]);
  const grouped = config.release.scenarioGroups.flat();
  assert.equal(grouped.length, config.release.requiredScenarios.length);
  assert.deepEqual([...grouped].sort(), [...config.release.requiredScenarios].sort());
  for (const scenario of scenarios) {
    assert.equal(scenario.requires.package, true);
    assert.equal(scenario.requires.scratch, true);
    assert.equal(Boolean(scenario.requires.exclusive), scenario === upgrade);
    const extend = () => extendContext(ctx, { scenario, options, config, cliVersion: config.evidenceCli });
    if (scenario === upgrade) assert.throws(extend, /requires a new scratch org/);
    else assert.doesNotThrow(extend);
  }
});

test('context hook requires the pinned evidence CLI and its lib helpers', () => {
  const { ctx } = context();
  const hook = { scenario: smoke, options: {}, config, cliVersion: config.evidenceCli };
  assert.doesNotThrow(() => extendContext(ctx, hook));
  assert.throws(
    () => extendContext(ctx, { ...hook, cliVersion: '0.2.2' }),
    /Evidence CLI 0\.4\.0 is required, found 0\.2\.2/,
  );
  assert.throws(
    () => extendContext(ctx, { ...hook, cliVersion: undefined }),
    /Evidence CLI 0\.4\.0 is required, found an older version/,
  );
  assert.throws(
    () => extendContext(ctx, { ...hook, config: { ...config, evidenceCli: undefined } }),
    /must pin evidenceCli/,
  );
  const missing = { ...ctx, lib: { ...ctx.lib } };
  delete missing.lib.samePackage;
  assert.throws(() => extendContext(missing, hook), /ctx\.lib\.samePackage is missing/);
});

test('ledger-lifecycle rejects AllUsers before checking the installed version', () => {
  const { ctx } = context('AllUsers');
  const sfJson = test.mock.fn(() => installed(packageId));
  ctx.sfJson = sfJson;

  assert.throws(() => ledgerLifecycle.setup(ctx), /ledger-lifecycle requires --security-type AdminsOnly/);
  assert.equal(sfJson.mock.callCount(), 0);
});

test('uninstall-removal rejects AllUsers before checking the installed version', () => {
  const { ctx } = context('AllUsers');
  const sfJson = test.mock.fn(() => installed(packageId));
  ctx.sfJson = sfJson;

  assert.throws(() => uninstallRemoval.setup(ctx), /uninstall-removal requires --security-type AdminsOnly/);
  assert.equal(sfJson.mock.callCount(), 0);
});

function describe(name) {
  const types = {
    AutoNumber: 'string',
    Text: 'string',
    Lookup: 'reference',
    MasterDetail: 'reference',
    DateTime: 'datetime',
    Picklist: 'picklist',
    Checkbox: 'boolean',
    LongTextArea: 'textarea',
    Number: 'double',
  };
  const object = contract.objects[name];
  return {
    fields: Object.entries(object.fields).map(([field, info]) => ({
      name: field,
      type: types[info.type],
      autoNumber: info.type === 'AutoNumber',
      referenceTo: info.referenceTo ? [info.referenceTo] : [],
      picklistValues: info.values?.map((value) => ({ active: true, value })),
      nillable: info.type !== 'Checkbox' && !info.required,
      updateable: !info.readOnly,
      externalId: Boolean(info.externalId),
      unique: Boolean(info.unique),
      length: info.length ?? 0,
      restrictedPicklist: Boolean(info.restrictedPicklist),
      caseSensitive: info.caseSensitive ?? true,
    })),
    childRelationships: Object.entries(object.childRelationships).map(([relationshipName, childSObject]) => {
      const [field, info] = Object.entries(contract.objects[childSObject].fields).find(
        ([, meta]) => meta.referenceTo === name && meta.relationshipName + '__r' === relationshipName,
      );
      return { relationshipName, childSObject, field, cascadeDelete: info.type === 'MasterDetail' };
    }),
  };
}

function validationRulesFor(object) {
  const objectIndex = Object.keys(contract.objects).indexOf(object) + 1;
  return Object.entries(contract.objects[object].validationRules ?? {}).map(([ValidationName, rule], index) => ({
    Id: `03d${String(objectIndex).padStart(6, '0')}${String(index + 1).padStart(6, '0')}AAA`,
    EntityDefinition: { QualifiedApiName: object },
    ValidationName,
    Active: rule.active,
    Metadata: { errorConditionFormula: rule.errorConditionFormula },
  }));
}

function queryValidationRules(args, mutateRule) {
  assert.ok(args.includes('--use-tooling-api'));
  const query = args.at(-1);
  assert.doesNotMatch(query, /\bErrorConditionFormula\b/i);
  const idMatch = query.match(/^SELECT Metadata FROM ValidationRule WHERE Id = '([^']+)'$/);
  if (idMatch) {
    const [, id] = idMatch;
    for (const object of Object.keys(contract.objects)) {
      const records = validationRulesFor(object);
      for (const rule of records) mutateRule?.(object, rule);
      const match = records.find((rule) => rule.Id === id);
      if (match) return { result: { records: [{ Id: match.Id, Metadata: match.Metadata }] } };
    }
    return { result: { records: [] } };
  }
  const objectMatch = query.match(
    /^SELECT Id, ValidationName, Active FROM ValidationRule WHERE EntityDefinition\.QualifiedApiName = '([^']+)'$/,
  );
  assert.ok(objectMatch, `Unexpected ValidationRule query: ${query}`);
  const [, object] = objectMatch;
  const records = validationRulesFor(object);
  for (const rule of records) mutateRule?.(object, rule);
  return {
    result: {
      records: records
        .filter((rule) => !rule._deleted)
        .map(({ Id, ValidationName, Active }) => ({ Id, ValidationName, Active })),
    },
  };
}

test('install-smoke accepts matching describes and reports field, picklist, reference and relationship drift', () => {
  for (const drift of [false, true]) {
    const { ctx, artifacts, checks } = context();
    ctx.sfJson = (args) => {
      if (args.join(' ') === 'package installed list') return installed(packageId.slice(0, 15));
      if (args[0] === 'data' && args[1] === 'query') return queryValidationRules(args);
      assert.deepEqual(args.slice(0, 3), ['sobject', 'describe', '--sobject']);
      const result = describe(args[3]);
      if (drift && args[3] === 'wdn_Persona_Assignment__c') {
        result.fields = result.fields.filter((field) => field.name !== 'wdn_Revoked_On__c');
        result.fields.find((field) => field.name === 'wdn_Status__c').picklistValues.pop();
        result.fields.find((field) => field.name === 'wdn_User__c').referenceTo = ['Contact'];
        result.childRelationships = [];
      }
      if (drift && args[3] === 'wdn_Persona__c') {
        result.childRelationships.find((child) => child.relationshipName === 'wdn_PersonaComponents__r').cascadeDelete =
          false;
      }
      return { result };
    };
    ctx.soql = (query) =>
      query.includes('FROM CustomPermission')
        ? [{ DeveloperName: MAINTENANCE }]
        : BASE_PERMISSION_SETS.map((Name) => ({ Name }));
    assert.equal(smoke.setup(ctx), true);
    assert.equal(smoke.verify(ctx), !drift);
    assert.equal(checks.at(-1).passed, !drift);
    assert.deepEqual(
      artifacts.get('scenario/contract-diff.json').map((diff) => diff.path),
      drift
        ? [
            'wdn_Persona_Assignment__c.wdn_Revoked_On__c',
            'wdn_Persona_Assignment__c.wdn_Status__c.values',
            'wdn_Persona_Assignment__c.wdn_User__c.referenceTo',
            'wdn_Persona_Assignment__c.childRelationships.wdn_AssignmentProvisionedGrants__r',
            'wdn_Persona_Component__c.wdn_Persona__c.type',
          ]
        : [],
    );
    assert.equal(contract.objects.wdn_Persona_Assignment__c.fields.wdn_Assignment_Key__c.readOnlyByPermissionSet, true);
  }
});

test('contractCheck reports drift in writer constraints and validation rules', () => {
  const cases = [
    {
      name: 'required expectation',
      mutateField: (object, field) => {
        if (object === 'wdn_Persona_Component__c' && field.name === 'wdn_Reference__c') field.nillable = true;
      },
      paths: ['wdn_Persona_Component__c.wdn_Reference__c.required'],
    },
    {
      name: 'readOnly expectation',
      mutateField: (object, field) => {
        if (object === 'wdn_Persona__c' && field.name === 'Name') field.updateable = false;
      },
      paths: ['wdn_Persona__c.Name.readOnly'],
    },
    {
      name: 'externalId expectation',
      mutateField: (object, field) => {
        if (object === 'wdn_Persona_Assignment__c' && field.name === 'wdn_Assignment_Key__c') field.externalId = false;
      },
      paths: ['wdn_Persona_Assignment__c.wdn_Assignment_Key__c.externalId'],
    },
    {
      name: 'unique true changed to false',
      mutateField: (object, field) => {
        if (object === 'wdn_Persona__c' && field.name === 'wdn_Api_Name__c') field.unique = false;
      },
      paths: ['wdn_Persona__c.wdn_Api_Name__c.unique'],
    },
    {
      name: 'unique false changed to true',
      mutateField: (object, field) => {
        if (object === 'wdn_Persona_Component__c' && field.name === 'wdn_Reference__c') field.unique = true;
      },
      paths: ['wdn_Persona_Component__c.wdn_Reference__c.unique'],
    },
    {
      name: 'field length',
      mutateField: (object, field) => {
        if (object === 'wdn_Persona_Component__c' && field.name === 'wdn_Reference__c') field.length = 254;
      },
      paths: ['wdn_Persona_Component__c.wdn_Reference__c.length'],
    },
    {
      name: 'case sensitivity',
      mutateField: (object, field) => {
        if (object === 'wdn_Persona_Component__c' && field.name === 'wdn_Component_Key__c') field.caseSensitive = true;
      },
      paths: ['wdn_Persona_Component__c.wdn_Component_Key__c.caseSensitive'],
    },
    {
      name: 'restricted picklist true changed to false',
      mutateField: (object, field) => {
        if (object === 'wdn_Reconciliation_Item__c' && field.name === 'wdn_Category__c')
          field.restrictedPicklist = false;
      },
      paths: ['wdn_Reconciliation_Item__c.wdn_Category__c.restrictedPicklist'],
    },
    {
      name: 'restricted picklist false changed to true',
      mutateField: (object, field) => {
        if (object === 'wdn_Reconciliation_Item__c' && field.name === 'wdn_Action__c') field.restrictedPicklist = true;
      },
      paths: ['wdn_Reconciliation_Item__c.wdn_Action__c.restrictedPicklist'],
    },
    {
      name: 'validation rule active flag',
      mutateRule: (object, rule) => {
        if (object === 'wdn_Reconciliation_Run__c' && rule.ValidationName === 'wdn_Counts_Non_Negative')
          rule.Active = false;
      },
      paths: ['wdn_Reconciliation_Run__c.validationRules.wdn_Counts_Non_Negative.active'],
    },
    {
      name: 'validation rule formula',
      mutateRule: (object, rule) => {
        if (object === 'wdn_Reconciliation_Run__c' && rule.ValidationName === 'wdn_Counts_Non_Negative')
          rule.Metadata.errorConditionFormula = rule.Metadata.errorConditionFormula.replace(
            'wdn_Planned_Count__c<0',
            'wdn_Planned_Count__c<1',
          );
      },
      paths: ['wdn_Reconciliation_Run__c.validationRules.wdn_Counts_Non_Negative.errorConditionFormula'],
    },
    {
      name: 'missing validation rule',
      mutateRule: (object, rule) => {
        if (object === 'wdn_Reconciliation_Run__c' && rule.ValidationName === 'wdn_Counts_Non_Negative')
          rule._deleted = true;
      },
      paths: [
        'wdn_Reconciliation_Run__c.validationRules.wdn_Counts_Non_Negative.active',
        'wdn_Reconciliation_Run__c.validationRules.wdn_Counts_Non_Negative.errorConditionFormula',
      ],
    },
  ];
  for (const { name, mutateField, mutateRule, paths } of cases) {
    const { ctx, artifacts, checks } = context();
    ctx.sfJson = (args) => {
      if (args[0] === 'data' && args[1] === 'query') return queryValidationRules(args, mutateRule);
      assert.deepEqual(args.slice(0, 3), ['sobject', 'describe', '--sobject']);
      const result = describe(args[3]);
      for (const field of result.fields) mutateField?.(args[3], field);
      return { result };
    };
    assert.equal(contractCheck(ctx), false, name);
    assert.deepEqual(
      artifacts.get('scenario/contract-diff.json').map((diff) => diff.path),
      paths,
      name,
    );
    assert.equal(checks[0].name, 'Subscriber validation rules match contract.json', name);
    assert.equal(checks[0].passed, !paths.some((path) => path.includes('.validationRules.')), name);
    assert.equal(checks[1].name, 'Subscriber schema matches contract.json', name);
    assert.equal(checks[1].passed, false, name);
  }
});

function mockSmokeWrites(ctx) {
  const ran = [];
  let held;
  let probe = false;
  ctx.lib.withPermissionSet = (actualCtx, key, name, action, scope) => {
    assert.equal(actualCtx, ctx);
    assert.ok(ctx.user(key));
    assert.deepEqual(scope, BASE_PERMISSION_SETS);
    assert.equal(held, undefined);
    held = name;
    try {
      return action();
    } finally {
      held = undefined;
    }
  };
  ctx.soql = (query) =>
    query.includes('FROM SetupEntityAccess') || query.includes('FROM ObjectPermissions')
      ? []
      : query.includes('FROM PermissionSet WHERE Name')
        ? [{ Id: 'probe-permset' }]
        : query.includes('FROM PermissionSetAssignment')
          ? held
            ? [{ Id: 'assignment', PermissionSet: { Name: held } }]
            : []
          : [{ Id: userId }];
  ctx.sfJson = (args) => {
    if (args[1] === 'create') {
      assert.deepEqual(args.slice(0, 5), ['data', 'create', 'record', '--sobject', 'PermissionSetAssignment']);
      assert.match(args[6], /PermissionSetId=probe-permset$/);
      probe = true;
      return { result: { id: 'probe-assignment' } };
    }
    if (args.includes('probe-assignment')) {
      probe = false;
      return;
    }
    assert.fail('Unexpected Salesforce call: ' + args.join(' '));
  };
  ctx.runAnonymous = (source, options) => {
    ran.push({ source, asUser: options?.asUser, held, probe });
    return {
      logs: [
        ['PERSONA', personaId],
        ['ASSIGNMENT', assignmentId],
        ['RUN', runId],
        ['ITEM', itemId],
        ['GRANT', grantId],
      ]
        .map(([key, id]) => `|DEBUG|${key}=${id}`)
        .join('\n'),
    };
  };
  return { ran, permissionSet: () => held };
}

function mockBootstrap(ctx) {
  const originalSoql = ctx.soql;
  const originalSf = ctx.sfJson;
  const admin = 'admin@example.test';
  const groupIds = { [READ_WRITE]: 'writer-group', [READ_ONLY]: 'reader-group' };
  const memberships = new Set();
  const calls = [];
  const assignments = [];
  ctx.soql = (query) => {
    if (query.includes('FROM Group WHERE')) {
      return [{ Id: query.includes(READ_WRITE) ? groupIds[READ_WRITE] : groupIds[READ_ONLY] }];
    }
    if (query.includes('FROM GroupMember')) {
      const [, group, user] = query.match(/GroupId = '([^']+)' AND UserOrGroupId = '([^']+)'/);
      return memberships.has(`${group}/${user}`) ? [{ Id: 'member' }] : [];
    }
    if (query.includes('FROM User WHERE') && query.includes(admin)) return [{ Id: 'admin-id' }];
    if (query.includes('FROM PermissionSetAssignment') && query.includes('Assignee.Username IN')) {
      return assignments.filter((row) => query.includes(`'${row.Assignee.Username}'`));
    }
    if (query.includes("RowCause = 'Rule'")) {
      return [
        { UserOrGroupId: groupIds[READ_WRITE], AccessLevel: 'Edit' },
        { UserOrGroupId: groupIds[READ_ONLY], AccessLevel: 'Read' },
      ];
    }
    return originalSoql(query);
  };
  ctx.sfJson = (args) => {
    if (args[0] === 'project') {
      calls.push('deploy');
      assert.deepEqual(args.slice(1, 5), ['deploy', 'start', '--source-dir', join(root, 'sfdx-source/unpackaged')]);
    } else if (args[0] === 'org' && args[1] === 'display') {
      return { result: { username: admin } };
    } else if (args[0] === 'org' && args[1] === 'assign') {
      assignments.push({ Id: args[4], PermissionSet: { Name: args[4] }, Assignee: { Username: admin } });
    } else if (args.includes('GroupMember')) {
      assert.equal(args.at(-1), 'GroupId=writer-group UserOrGroupId=admin-id');
      memberships.add('writer-group/admin-id');
    } else if (args[0] === 'warden' && args[1] === 'persona') {
      calls.push('import');
      assert.equal(args.at(-1), join(root, 'personas/warden-base.personas.json'));
      assert.ok(memberships.has('writer-group/admin-id'));
      assert.deepEqual(
        assignments.map(({ Id }) => Id),
        [INTEGRATION, PUBLISHER],
      );
    } else if (args[0] === 'warden' && args[1] === 'provision') {
      calls.push('provision');
      assert.ok(args.includes('--no-prompt'));
      assert.equal(args[args.indexOf('--persona-source') + 1], 'org');
      const { users } = JSON.parse(readFileSync(args[3], 'utf8'));
      assert.deepEqual(users, [{ Username: ctx.user('base-integration'), personas: ['warden_operator'] }]);
      assignments.push({
        Id: 'bootstrap-set',
        PermissionSet: { Name: INTEGRATION },
        Assignee: { Username: users[0].Username },
      });
      memberships.add(`writer-group/${userId}`);
    } else if (args.includes('bootstrap-set')) {
      assert.equal(args[1], 'delete');
      calls.push('clear-fixture-set');
      assignments.pop();
    } else {
      return originalSf(args);
    }
  };
  return calls;
}

test('install-smoke bootstraps sharing before isolated user mode writes and the guard', async () => {
  const { ctx, checks, artifacts } = context();
  const { ran, permissionSet } = mockSmokeWrites(ctx);
  const bootstrap = mockBootstrap(ctx);
  await smoke.run(ctx);
  assert.deepEqual(bootstrap, ['deploy', 'import', 'provision', 'clear-fixture-set']);
  assert.deepEqual(
    ran.map((call) => call.held),
    [PUBLISHER, PUBLISHER, PUBLISHER, undefined, INTEGRATION, INTEGRATION, INTEGRATION, INTEGRATION, INTEGRATION],
  );
  assert.equal(ran[3].asUser, undefined);
  assert.ok(
    ran
      .filter((call) => call.held)
      .every((call) => call.asUser === 'base-integration' && call.source.includes('USER_MODE')),
  );
  assert.match(ran.at(-1).source, /Database\.delete\(guardProbe, false\);/);
  const duplicateProbes = ran.filter((call) => call.source.includes('StatusCode.DUPLICATE_VALUE'));
  assert.deepEqual(
    duplicateProbes.map((call) => [call.held, call.probe]),
    [
      [PUBLISHER, false],
      [INTEGRATION, true],
    ],
  );
  assert.match(duplicateProbes[0].source, /new wdn_Persona_Component__c/);
  assert.match(duplicateProbes[1].source, /new wdn_Persona_Assignment__c/);
  const reactivation = ran.find((call) => call.source.includes('revoked.wdn_Assignment_Key__c'));
  assert.equal(reactivation.held, INTEGRATION);
  assert.equal(reactivation.probe, false);
  assert.match(reactivation.source, /System\.assertEquals\(revoked\.Id, active\.Id\)/);
  assert.deepEqual(
    ran.filter((call) => call.probe),
    [duplicateProbes[1], ran.at(-1)],
  );
  // Anonymous Apex rejects an explicit system access level, and non-admin
  // users cannot call FeatureManagement or UserInfo there.
  assert.ok(ran.every((call) => !/SYSTEM_MODE|\bas system\b|FeatureManagement|UserInfo/i.test(call.source)));
  // wdn_Target_Id__c is an 18-character ID field.
  const targetIds = ran.flatMap((call) =>
    [...call.source.matchAll(/wdn_Target_Id__c'?\s*[=,]\s*'([^']*)'/g)].map((match) => match[1]),
  );
  assert.ok(targetIds.length >= 2 && targetIds.every((id) => id.length <= 18), targetIds.join(', '));
  assert.equal(permissionSet(), undefined);
  assert.equal(artifacts.get('scenario/smoke.json').grantId, grantId);
  assert.ok(checks.every((check) => check.passed));
});

test('identity selection prefers available Platform seats and can reuse one Salesforce seat', () => {
  for (const seats of [0, 2]) {
    const { ctx } = context();
    ctx.soql = (query) =>
      query.includes('FROM UserLicense')
        ? [
            { Name: 'Salesforce', TotalLicenses: 2, UsedLicenses: 1 },
            { Name: 'Salesforce Platform', TotalLicenses: seats, UsedLicenses: 0 },
          ]
        : [];
    assert.deepEqual(
      testIdentities(ctx, true).map(({ license }) => license),
      seats ? ['Salesforce Platform', 'Salesforce Platform'] : ['Salesforce'],
    );
    assert.deepEqual(
      ctx.lib.usernameFor.mock.calls.map(({ arguments: args }) => args),
      [
        ['base-integration', orgId, 'warden'],
        ['base-publisher', orgId, 'warden'],
      ],
    );
  }
});

test('install-upgrade records an explicit beta refusal as blocked and propagates unrelated failures', async () => {
  const { artifacts, checks, ctx } = context();
  const message = 'You cannot upgrade a beta package. Uninstall the existing version first.';
  ctx.lib.installPackage = async (sfJson, id, options) => {
    assert.equal(sfJson, ctx.sfJson);
    assert.equal(id, upgradeFrom);
    assert.deepEqual(options, { securityType: 'AdminsOnly' });
    throw new SfError({ status: 1, message });
  };
  assert.equal(await upgrade.deploy(ctx), false);
  assert.equal(artifacts.get('scenario/install-predecessor.json').message, message);
  assert.equal(checks[0].outcome, 'blocked');
  ctx.lib.installPackage = async () => {
    throw new SfError({ status: 1, message: 'Network timeout' });
  };
  await assert.rejects(() => upgrade.deploy(ctx), /Network timeout/);
});

test('install-upgrade starts from the captured IDs and reports lost rows or a blocked upgrade', async () => {
  const itemObject = 'wdn_Reconciliation_Item__c';
  for (const outcome of ['preserved', 'lost', 'blocked', 'incompatible']) {
    const { ctx, artifacts, checks } = context();
    mockSmokeWrites(ctx);
    const bootstrap = mockBootstrap(ctx);
    const permissionCall = ctx.sfJson;
    const permissionQuery = ctx.soql;
    let version = upgradeFrom;
    ctx.lib.installPackage = async (_sfJson, id) => {
      if (outcome === 'blocked') {
        throw new Error(
          'Package install failed: ' +
            JSON.stringify({
              Status: 'ERROR',
              Errors: ['You cannot upgrade a beta package.'],
            }),
        );
      }
      if (outcome === 'incompatible') {
        throw new SfError({ message: 'Unsupported custom field type conversion attempted' });
      }
      version = id;
      return { status: 'SUCCESS' };
    };
    ctx.sfJson = (args) => {
      if (args[1] === 'installed') return installed(version);
      if (args[1] === 'describe') return { result: describe(args[3]) };
      if (args[1] === 'query') {
        const query = args.at(-1);
        if (query.includes('FROM ValidationRule')) return queryValidationRules(args);
        return { result: { records: [{ QualifiedApiName: 'wdn_Persona__c', InternalSharingModel: 'Edit' }] } };
      }
      return permissionCall(args);
    };
    ctx.soql = (query) => {
      if (!query.endsWith('ORDER BY Id')) return permissionQuery(query);
      return query.includes(itemObject) && version === packageId && outcome === 'lost' ? [] : [{ Id: itemId }];
    };
    assert.equal(upgrade.setup(ctx), true);
    assert.equal(ctx.packageVersion.mock.callCount(), 0);
    assert.equal(await upgrade.run(ctx), undefined);
    await upgrade.verify(ctx);
    assert.deepEqual(artifacts.get('scenario/data-before.json')[itemObject], [itemId]);
    if (['blocked', 'incompatible'].includes(outcome)) {
      assert.equal(checks.at(-1).outcome, 'blocked');
      if (outcome === 'blocked') {
        assert.deepEqual(artifacts.get('scenario/upgrade.json').detail.Errors, ['You cannot upgrade a beta package.']);
      }
      assert.equal(artifacts.has('scenario/data-after.json'), false);
      assert.equal(ctx.packageVersion.mock.callCount(), 0);
      assert.deepEqual(bootstrap, []);
      continue;
    }
    assert.deepEqual(ctx.packageVersion.mock.calls[0].arguments, ['0.1.0.2']);
    assert.equal(checks.find(({ name }) => name.startsWith(itemObject)).passed, outcome === 'preserved');
    assert.equal(artifacts.get('scenario/smoke-after.json').grantId, grantId);
    assert.deepEqual(bootstrap, ['deploy', 'import', 'provision', 'clear-fixture-set']);
  }
});

test('maintenance purge requests the isolated maintenance permission and propagates purge errors', () => {
  const { ctx } = context();
  const failure = new Error('purge failed');
  ctx.user = (key) => key + '@example.test';
  ctx.lib.withPermissionSet = (actualCtx, key, name, action, scope) => {
    assert.equal(actualCtx, ctx);
    assert.equal(key, 'base-no-group');
    assert.equal(name, MAINTENANCE);
    assert.deepEqual(scope, BASE_PERMISSION_SETS);
    return action();
  };
  ctx.soql = (query) => {
    if (query.includes('FROM User WHERE')) assert.match(query, /base-no-group/);
    return [{ Id: userId }];
  };
  ctx.runAnonymous = (source, { asUser }) => {
    assert.equal(asUser, 'base-no-group');
    assert.match(source, /Database.delete\(new wdn_Provisioned_Grant__c.*AccessLevel.USER_MODE\);/);
    assert.match(source, /Database.delete\(new wdn_Reconciliation_Run__c.*AccessLevel.USER_MODE\);/);
    throw failure;
  };
  assert.throws(
    () => maintenancePurge(ctx, { grantId, runId }),
    (error) => error === failure,
  );
});

test('ledger guard checks fail when the revocation Apex call fails', () => {
  const { ctx } = context();
  ctx.user = (key) => (key === 'base-integration' ? 'operator@example.test' : undefined);
  ctx.soql = (query) => {
    if (query.includes('FROM User WHERE')) return [{ Id: userId }];
    if (query.includes('FROM PermissionSet WHERE')) return [{ Id: 'probe' }];
    return [];
  };
  ctx.sfJson = (args) => {
    if (args[0] === 'data' && args[1] === 'create') return { result: { id: 'probe-assignment' } };
    return {};
  };
  let calls = 0;
  ctx.runAnonymous = (source, { asUser } = {}) => {
    calls++;
    if (source.includes('STAMPED=')) throw new Error('revocation call failed');
    assert.equal(asUser, 'base-integration');
    return { logs: '' };
  };
  assert.throws(() => exerciseGuard(ctx, { grantId, runId, itemId }), /revocation call failed/);
  assert.equal(calls, 5);
});

test('ledger sharing probes use distinct identities against the same admin-owned targets', async () => {
  const { ctx, checks, artifacts } = context();
  const componentId = 'a05000000000001AAA';
  const outsiderRun = 'a02000000000002AAA';
  const identities = {
    'base-integration': userId,
    'base-no-group': '005000000000002AAA',
    'base-viewer': '005000000000003AAA',
  };
  ctx.user = (key) => identities[key] && `${key}@example.test`;
  ctx.soql = (query) => {
    if (query.includes('FROM User WHERE')) {
      return [{ Id: identities[Object.keys(identities).find((key) => query.includes(ctx.user(key)))] }];
    }
    if (query.includes('FROM Group WHERE')) return [{ Id: query.includes(READ_WRITE) ? 'writers' : 'readers' }];
    assert.match(query, /__Share/);
    return [
      { UserOrGroupId: 'writers', AccessLevel: 'Edit' },
      { UserOrGroupId: 'readers', AccessLevel: 'Read' },
    ];
  };
  let held;
  ctx.lib.withPermissionSet = (_ctx, key, set, action, scope) => {
    assert.deepEqual(scope, BASE_PERMISSION_SETS);
    held = { key, set };
    try {
      return action();
    } finally {
      held = undefined;
    }
  };
  const probes = [];
  ctx.runAnonymous = (source, options) => {
    const asUser = options?.asUser;
    assert.equal(asUser ?? undefined, held?.key);
    probes.push({ set: held?.set, source, asUser });
    const ids = asUser
      ? { RUN: outsiderRun }
      : {
          RUN: runId,
          ITEM: itemId,
          GRANT: grantId,
          PERSONA: personaId,
          COMPONENT: componentId,
          ASSIGNMENT: assignmentId,
        };
    const flags = ['OUTSIDER_OK', 'WRITER_OK', 'VIEWER_OK', 'VIEWER_WITH_EDIT_OK'].map((key) => `|DEBUG|${key}=true`);
    return {
      logs: [...Object.entries(ids).map(([name, id]) => `|DEBUG|${name}=${id}`), ...flags].join('\n'),
    };
  };
  await exerciseSharing(ctx);
  const [, , outsider, writer, viewer, viewerWithEdit] = probes;
  assert.deepEqual(
    probes.slice(0, 2).map(({ asUser }) => asUser),
    [undefined, null],
  );
  assert.deepEqual(
    probes.slice(2).map(({ asUser, set }) => [asUser, set]),
    [
      ['base-no-group', INTEGRATION],
      ['base-integration', INTEGRATION],
      ['base-viewer', VIEWER],
      ['base-viewer', INTEGRATION],
    ],
  );
  assert.match(outsider.source, /AccessLevel.USER_MODE[\s\S]*INSUFFICIENT_ACCESS_ON_CROSS_REFERENCE_ENTITY/);
  for (const id of [runId, assignmentId, grantId]) {
    for (const probe of [outsider, writer, viewer]) assert.ok(probe.source.includes(id));
  }
  assert.ok([writer, viewer].every(({ source }) => source.includes(outsiderRun)));
  assert.match(viewerWithEdit.source, /StatusCode.INSUFFICIENT_ACCESS_OR_READONLY/);
  assert.equal(artifacts.get('scenario/cross-owner-sharing.json').nonMemberRunId, outsiderRun);
  assert.equal(checks.length, 3);
});

test('install-security checks retrieved owner rules, Private defaults and access posture', async () => {
  const profiles = ['Standard User', 'System Administrator'];
  const missingModifyAll = 'wdn_Reconciliation_Item__c';
  for (const [securityType, granted, passes, drift, extraViewAllSet, omitModifyAll] of [
    ['AdminsOnly', ['System Administrator'], true, false],
    ['AllUsers', profiles, true, false],
    ['AllUsers', ['System Administrator'], false, false],
    ['AdminsOnly', profiles, false, false],
    ['AdminsOnly', ['System Administrator'], true, true],
    ['AdminsOnly', ['System Administrator'], true, false, INTEGRATION],
    ['AdminsOnly', ['System Administrator'], true, false, MAINTENANCE],
    ['AdminsOnly', ['System Administrator'], true, false, null, true],
  ]) {
    const { ctx, artifacts, checks, metrics } = context(securityType);
    ctx.sfJson = (args) => {
      if (args[0] === 'package') return installed(packageId);
      if (args[1] === 'query') {
        assert.ok(args.includes('--use-tooling-api'));
        const records = PRIVATE_OBJECTS.map((QualifiedApiName) => ({
          QualifiedApiName,
          InternalSharingModel: drift && QualifiedApiName === PRIVATE_OBJECTS[0] ? 'Edit' : 'Private',
        }));
        return { result: { records } };
      }
      if (args[1] === 'deploy') return;
      assert.equal(args[1], 'retrieve');
      const output = join(args[args.indexOf('--target-metadata-dir') + 1], 'unpackaged', 'sharingRules');
      mkdirSync(output, { recursive: true });
      for (const object of PRIVATE_OBJECTS) {
        assert.ok(args.includes(`SharingRules:${object}`));
        const xml = readFileSync(
          join(root, 'sfdx-source/unpackaged/main/sharingRules', `${object}.sharingRules-meta.xml`),
          'utf8',
        );
        writeFileSync(join(output, `${object}.sharingRules`), drift ? xml.replace('>Edit<', '>Read<') : xml);
      }
    };
    ctx.soql = (query) => {
      if (query.includes('FROM Profile')) {
        return [...profiles, 'Chatter Free User'].map((Name) => ({
          Name,
          UserLicense: { LicenseDefinitionKey: Name === 'Chatter Free User' ? 'CSN_User' : 'SFDC' },
        }));
      }
      if (query.includes('FROM SetupEntityAccess')) {
        return [
          ...granted.map((Name) => ({ Parent: { Profile: { Name }, IsOwnedByProfile: true } })),
          { Parent: { Name: MAINTENANCE, IsOwnedByProfile: false } },
        ];
      }
      if (query.includes('FROM Group')) {
        return [READ_WRITE, READ_ONLY].map((DeveloperName) => ({ DeveloperName, DoesIncludeBosses: false }));
      }
      if (query.includes('Parent.IsOwnedByProfile = false')) {
        assert.match(query, /FROM ObjectPermissions/);
        assert.match(query, /\bPermissionsViewAllRecords\b/);
        assert.match(query, /\bPermissionsModifyAllRecords\b/);
        assert.ok(BASE_PERMISSION_SETS.every((name) => query.includes(`'${name}'`)));
        return [
          ...Object.keys(contract.objects).map((SobjectType) => ({
            Parent: { Name: VIEWER },
            SobjectType,
            PermissionsRead: true,
            PermissionsEdit: drift,
            PermissionsViewAllRecords: drift,
          })),
          {
            Parent: { Name: INTEGRATION },
            SobjectType: 'wdn_Reconciliation_Run__c',
            PermissionsDelete: drift,
            PermissionsModifyAllRecords: drift,
          },
          ...LEDGER_OBJECTS.map((SobjectType) => ({
            Parent: { Name: MAINTENANCE },
            SobjectType,
            PermissionsViewAllRecords: true,
            PermissionsModifyAllRecords: !omitModifyAll || SobjectType !== missingModifyAll,
          })),
          ...(extraViewAllSet
            ? [
                {
                  Parent: { Name: extraViewAllSet },
                  SobjectType: 'wdn_Persona__c',
                  PermissionsViewAllRecords: true,
                  PermissionsModifyAllRecords: true,
                },
              ]
            : []),
        ];
      }
      assert.match(query, /FROM ObjectPermissions/);
      assert.ok(Object.keys(contract.objects).every((name) => query.includes(name)));
      return [...profiles].reverse().map((Name) => ({
        Parent: { Profile: { Name } },
        SobjectType: 'wdn_Persona__c',
        PermissionsRead: true,
      }));
    };
    assert.equal(security.setup(ctx), true);
    await security.run(ctx);
    security.verify(ctx);
    assert.equal(checks.at(-1).passed, passes);
    const viewAllCheck = checks.find(
      ({ name }) => name === 'View All is limited to Ledger Maintenance on ledger objects',
    );
    assert.equal(viewAllCheck?.passed, !drift && !extraViewAllSet);
    if (extraViewAllSet) {
      assert.deepEqual(JSON.parse(viewAllCheck.detail), [[extraViewAllSet, 'wdn_Persona__c']]);
    }
    const modifyAllCheck = checks.find(
      ({ name }) => name === 'Modify All is granted exactly to Ledger Maintenance on ledger objects',
    );
    assert.equal(modifyAllCheck?.passed, !drift && !extraViewAllSet && !omitModifyAll);
    assert.deepEqual(JSON.parse(modifyAllCheck.detail), {
      unexpected: drift
        ? [[INTEGRATION, 'wdn_Reconciliation_Run__c']]
        : extraViewAllSet
          ? [[extraViewAllSet, 'wdn_Persona__c']]
          : [],
      missing: omitModifyAll ? [missingModifyAll] : [],
    });
    assert.equal(
      checks.slice(0, -2).every(({ passed }) => passed),
      !drift && !extraViewAllSet && !omitModifyAll,
    );
    assert.equal(artifacts.get('scenario/sharing.json').rules[PRIVATE_OBJECTS[0]].length, 2);
    assert.equal(metrics.profiles, 3);
    assert.equal(artifacts.get('scenario/profiles.json').length, 3);
    assert.equal(artifacts.get('scenario/custom-permission-grants.json').length, granted.length + 1);
    assert.deepEqual(
      artifacts.get('scenario/object-permissions.json').map(({ profile }) => profile),
      profiles,
    );
    if (!passes) assert.match(checks.at(-1).detail, /Standard User/);
  }
});

test('teardown helpers remove persona assignments, group members, probe permission sets, and sharing rules', () => {
  for (const hasProbes of [true, false]) {
    const calls = [];
    const deletes = [];
    let assignments = [{ Id: 'assignment-1' }, { Id: 'assignment-2' }];
    let probeAssignments = hasProbes ? [{ Id: 'probe-assignment-1' }] : [];
    let probeSets = hasProbes ? [{ Id: 'probe-delete-id' }, { Id: 'probe-create-id' }] : [];
    let members = [
      { Id: 'member-1', GroupId: 'rw-id' },
      { Id: 'member-2', GroupId: 'ro-id' },
    ];
    const ctx = {
      root,
      lib: { soqlLiteral: (value) => `'${value}'` },
      soql: (query) => {
        if (query.includes('FROM PermissionSetAssignment') && query.includes('PermissionSetId IN')) {
          assert.ok(query.includes("'probe-delete-id'") && query.includes("'probe-create-id'"));
          return probeAssignments;
        }
        if (query.includes('FROM PermissionSetAssignment')) return assignments;
        if (query.includes('FROM PermissionSet WHERE Name IN')) {
          assert.ok(query.includes(`'${DELETE_PROBE}'`) && query.includes(`'${ASSIGNMENT_CREATE_PROBE}'`));
          return probeSets;
        }
        if (query.includes('FROM Group WHERE')) {
          assert.ok(query.includes(query.includes(READ_WRITE) ? READ_WRITE : READ_ONLY));
          return [{ Id: query.includes(READ_WRITE) ? 'rw-id' : 'ro-id' }];
        }
        if (query.includes('FROM GroupMember WHERE')) {
          const [, group] = query.match(/GroupId = '([^']+)'/);
          return members.filter((member) => member.GroupId === group);
        }
        assert.fail(`Unexpected query: ${query}`);
      },
      sfJson: (args) => {
        calls.push(args);
        if (args[0] === 'data' && args[1] === 'delete' && args.includes('PermissionSetAssignment')) {
          const id = args.at(-1);
          deletes.push(['PermissionSetAssignment', id]);
          assignments = assignments.filter((row) => row.Id !== id);
          probeAssignments = probeAssignments.filter((row) => row.Id !== id);
          return {};
        }
        if (args[0] === 'data' && args[1] === 'delete' && args.includes('PermissionSet')) {
          const id = args.at(-1);
          deletes.push(['PermissionSet', id]);
          probeSets = probeSets.filter((row) => row.Id !== id);
          return {};
        }
        if (args[0] === 'data' && args[1] === 'delete' && args.includes('GroupMember')) {
          const id = args.at(-1);
          deletes.push(['GroupMember', id]);
          members = members.filter((row) => row.Id !== id);
          return {};
        }
        if (args[0] === 'project' && args[1] === 'deploy') {
          const manifest = args[args.indexOf('--manifest') + 1];
          const destructive = args[args.indexOf('--pre-destructive-changes') + 1];
          assert.match(readFileSync(manifest, 'utf8'), /<Package /);
          const xml = readFileSync(destructive, 'utf8');
          assert.deepEqual(
            [...xml.matchAll(/<members>([^<]+)<\/members>/g)].map((match) => match[1]),
            PRIVATE_OBJECTS.flatMap((object) => [
              `${object}.wdn_ReadWrite_To_ReadOnly`,
              `${object}.wdn_ReadWrite_To_ReadWrite`,
            ]),
          );
          assert.match(xml, /<name>SharingOwnerRule<\/name>/);
          return {};
        }
        assert.fail(`Unexpected call: ${args.join(' ')}`);
      },
    };
    assert.deepEqual(teardownPersonaSharing(ctx), {
      assignments: 2,
      groupMembers: 2,
      probePermissionSets: hasProbes ? 2 : 0,
    });
    assert.deepEqual(deletes, [
      ['PermissionSetAssignment', 'assignment-1'],
      ['PermissionSetAssignment', 'assignment-2'],
      ['GroupMember', 'member-1'],
      ['GroupMember', 'member-2'],
      ...(hasProbes
        ? [
            ['PermissionSetAssignment', 'probe-assignment-1'],
            ['PermissionSet', 'probe-delete-id'],
            ['PermissionSet', 'probe-create-id'],
          ]
        : []),
    ]);
    assert.equal(calls.filter((args) => args[0] === 'data').length, hasProbes ? 7 : 4);
    assert.equal(calls.filter((args) => args[0] === 'project').length, 1);
  }
});

function mockUninstallRemoval(ctx, { uninstall = 'success' } = {}) {
  const state = {
    assignments: [],
    members: [],
    installed: true,
    uninstalled: false,
    calls: [],
    records: { runId, itemId, grantId },
  };
  const deletes = [];
  ctx.user = (key) => ({ 'base-integration': 'integration@example.test', 'base-viewer': 'viewer@example.test' })[key];
  ctx.lib.withPermissionSet = (actualCtx, key, name, action, scope) => {
    assert.equal(actualCtx, ctx);
    assert.equal(key, 'base-integration');
    assert.equal(name, INTEGRATION);
    assert.deepEqual(scope, BASE_PERMISSION_SETS);
    return action();
  };
  ctx.runAnonymous = () => ({
    logs: [
      ['RUN', state.records.runId],
      ['ITEM', state.records.itemId],
      ['GRANT', state.records.grantId],
    ]
      .map(([key, id]) => `|DEBUG|${key}=${id}`)
      .join('\n'),
  });
  ctx.soql = (query) => {
    if (query.includes('FROM SetupEntityAccess')) return [];
    if (query.includes('FROM PermissionSetAssignment') && query.includes('Assignee.Username IN')) {
      return state.assignments.filter((row) => query.includes(`'${row.Assignee.Username}'`));
    }
    if (query.includes('FROM PermissionSetAssignment')) {
      return state.assignments.map(({ Id }) => ({ Id }));
    }
    if (query.includes('FROM PermissionSet WHERE Name IN')) {
      return [];
    }
    if (query.includes('FROM Group WHERE')) {
      assert.ok(query.includes(query.includes(READ_WRITE) ? READ_WRITE : READ_ONLY));
      return [{ Id: query.includes(READ_WRITE) ? 'rw-id' : 'ro-id' }];
    }
    if (query.includes('FROM GroupMember WHERE')) {
      const group = query.match(/GroupId = '([^']+)'/)?.[1];
      const user = query.match(/UserOrGroupId = '([^']+)'/)?.[1];
      return state.members
        .filter((member) => member.GroupId === group && (!user || member.UserOrGroupId === user))
        .map(({ Id }) => ({ Id }));
    }
    if (query.includes('FROM User WHERE')) {
      const username = query.match(/Username = '([^']+)'/)?.[1];
      return [{ Id: username === 'admin@example.test' ? 'admin-id' : userId }];
    }
    const record = query.match(/SELECT Id FROM (wdn_\w+__c) WHERE Id = '([^']+)'/);
    if (record) return state.uninstalled ? [] : [{ Id: record[2] }];
    if (query.includes('FROM EntityDefinition')) {
      return state.uninstalled ? [] : LEDGER_OBJECTS.map((QualifiedApiName) => ({ QualifiedApiName }));
    }
    assert.fail(`Unexpected query: ${query}`);
  };
  ctx.sfJson = (args) => {
    state.calls.push(args);
    if (args.join(' ') === 'package installed list') {
      return state.installed
        ? installed(packageId)
        : { result: [{ SubscriberPackageName: 'Other', SubscriberPackageVersionId: 'other' }] };
    }
    if (args[0] === 'org' && args[1] === 'display') return { result: { username: 'admin@example.test' } };
    if (args[0] === 'org' && args[1] === 'assign') {
      const name = args.at(-1);
      state.assignments.push({
        Id: `admin-${name}`,
        PermissionSet: { Name: name },
        Assignee: { Username: 'admin@example.test' },
      });
      return {};
    }
    if (args[0] === 'warden' && args[1] === 'persona') return {};
    if (args[0] === 'warden' && args[1] === 'provision') {
      const { users } = JSON.parse(readFileSync(args[args.indexOf('--users-def') + 1], 'utf8'));
      const { personas } = JSON.parse(readFileSync(join(root, 'personas/warden-base.personas.json'), 'utf8'));
      for (const user of users) {
        const [persona] = user.personas;
        const {
          permissionSets: [permissionSet],
          publicGroups: [group],
        } = personas[persona];
        state.assignments.push({
          Id: `fixture-${user.Username}-${permissionSet}`,
          PermissionSet: { Name: permissionSet },
          Assignee: { Username: user.Username },
        });
        state.members.push({
          Id: `member-${state.members.length + 1}`,
          GroupId: group === READ_WRITE ? 'rw-id' : 'ro-id',
          UserOrGroupId: userId,
        });
      }
      return {};
    }
    if (args[0] === 'project' && args[1] === 'deploy' && args.includes('--source-dir')) return {};
    if (args[0] === 'project' && args[1] === 'deploy') {
      assert.ok(args.includes('--manifest'));
      assert.ok(args.includes('--pre-destructive-changes'));
      return {};
    }
    if (args[0] === 'data' && args[1] === 'create' && args.includes('GroupMember')) {
      const values = args[args.indexOf('--values') + 1];
      const [, GroupId, UserOrGroupId] = values.match(/GroupId=(\S+) UserOrGroupId=(\S+)/);
      state.members.push({ Id: `member-${state.members.length + 1}`, GroupId, UserOrGroupId });
      return { result: { id: `member-${state.members.length}` } };
    }
    if (args[0] === 'data' && args[1] === 'delete' && args.includes('PermissionSetAssignment')) {
      const id = args.at(-1);
      deletes.push(['PermissionSetAssignment', id]);
      state.assignments = state.assignments.filter((row) => row.Id !== id);
      return {};
    }
    if (args[0] === 'data' && args[1] === 'delete' && args.includes('GroupMember')) {
      const id = args.at(-1);
      deletes.push(['GroupMember', id]);
      state.members = state.members.filter((row) => row.Id !== id);
      return {};
    }
    if (args[0] === 'package' && args[1] === 'uninstall') {
      if (uninstall === 'success') {
        state.installed = false;
        state.uninstalled = true;
        return { result: { Status: 'SUCCESS' } };
      }
      if (uninstall === 'refused') {
        throw new SfError({
          status: 1,
          message:
            "This permission set is assigned to one or more users. You can only delete permission sets that aren't assigned to users.",
        });
      }
      if (uninstall === 'error') {
        throw new SfError({ status: 1, message: 'Network timeout' });
      }
      if (uninstall === 'result-refused') {
        return {
          result: {
            Status: 'ERROR',
            Message:
              "This permission set is assigned to one or more users. You can only delete permission sets that aren't assigned to users.",
          },
        };
      }
      return { result: { Status: 'ERROR', Message: 'Uninstall failed' } };
    }
    assert.fail(`Unexpected call: ${args.join(' ')}`);
  };
  return { state, deletes };
}

test('uninstall-removal tears down bootstrap access and asserts a successful uninstall', async () => {
  const { ctx, artifacts, checks } = context();
  const { state, deletes } = mockUninstallRemoval(ctx);
  assert.equal(uninstallRemoval.setup(ctx), true);
  await uninstallRemoval.run(ctx);
  assert.deepEqual(state.assignments, []);
  assert.deepEqual(state.members, []);
  assert.ok(state.calls.some((args) => args.includes('--pre-destructive-changes')));
  assert.deepEqual(
    state.calls
      .filter((args) => args[0] === 'package')
      .map((args) => args[1])
      .sort(),
    ['installed', 'installed', 'uninstall'],
  );
  assert.ok(deletes.some(([sobject]) => sobject === 'PermissionSetAssignment'));
  assert.ok(deletes.some(([sobject]) => sobject === 'GroupMember'));
  assert.equal(artifacts.get('scenario/teardown.json').assignments, 2);
  assert.equal(artifacts.get('scenario/uninstall.json').outcome, 'uninstalled');
  assert.deepEqual(artifacts.get('scenario/uninstall.json').records, { runId, itemId, grantId });
  assert.equal(
    checks.find(({ name }) => name === 'Populated Run, Item and Grant remain before uninstall').passed,
    true,
  );
  assert.equal(
    checks.find(({ name }) => name === 'Uninstall removed the package and populated ledger objects').passed,
    true,
  );
  assert.ok(
    checks.every(({ passed }) => passed),
    JSON.stringify(checks.filter(({ passed }) => !passed)),
  );
});

test('uninstall-removal records refused and error uninstall outcomes as failures', async () => {
  for (const [uninstall, outcome] of [
    ['refused', 'refused'],
    ['result-refused', 'refused'],
    ['error', 'error'],
    ['result-error', 'incomplete'],
  ]) {
    const { ctx, artifacts, checks } = context();
    const { state } = mockUninstallRemoval(ctx, { uninstall });
    await uninstallRemoval.run(ctx);
    const artifact = artifacts.get('scenario/uninstall.json');
    assert.equal(artifact.outcome, outcome, uninstall);
    assert.equal(state.installed, true, uninstall);
    const uninstallCheck = checks.find(
      ({ name }) => name === 'Uninstall removed the package and populated ledger objects',
    );
    assert.equal(uninstallCheck.passed, false, uninstall);
    if (uninstall === 'result-error') assert.equal(uninstallCheck.detail, 'ERROR');
  }
});

import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import smoke from '../scenarios/install-smoke.mjs';
import upgrade from '../scenarios/install-upgrade.mjs';
import ledgerLifecycle, { exerciseSharing, maintenancePurge } from '../scenarios/ledger-lifecycle.mjs';
import security from '../scenarios/install-security.mjs';
import { readContract } from '../lib/contract.mjs';
import extendContext from '../lib/context.mjs';
import config from '../../../evidence.config.mjs';
import { testIdentities } from '../lib/fixtures.mjs';
import {
  BASE_PERMISSION_SETS,
  INTEGRATION,
  LEDGER_OBJECTS,
  MAINTENANCE,
  PUBLISHER,
  VIEWER,
} from '../lib/permissions.mjs';
import { PRIVATE_OBJECTS, READ_ONLY, READ_WRITE } from '../lib/sharing.mjs';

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
  Object.assign(ctx, extendContext(ctx, { scenario: smoke, options: {}, config }));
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

test('only smoke accepts an explicitly supplied scratch org, and all four scenarios are required for releases', () => {
  const { ctx } = context();
  const options = { org: 'disposable' };
  const scenarios = [smoke, upgrade, ledgerLifecycle, security];
  assert.deepEqual(
    config.release.requiredScenarios,
    scenarios.map(({ name }) => name),
  );
  for (const scenario of scenarios) {
    assert.equal(scenario.requires.package, true);
    assert.equal(scenario.requires.scratch, true);
    const extend = () => extendContext(ctx, { scenario, options, config });
    if (scenario === smoke) assert.doesNotThrow(extend);
    else assert.throws(extend, /requires a new scratch org/);
  }
});

test('ledger-lifecycle rejects AllUsers before checking the installed version', () => {
  const { ctx } = context('AllUsers');
  const sfJson = test.mock.fn(() => installed(packageId));
  ctx.sfJson = sfJson;

  assert.throws(() => ledgerLifecycle.setup(ctx), /ledger-lifecycle requires --security-type AdminsOnly/);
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
    })),
    childRelationships: Object.entries(object.childRelationships).map(([relationshipName, childSObject]) => {
      const [field, info] = Object.entries(contract.objects[childSObject].fields).find(
        ([, meta]) => meta.referenceTo === name && meta.relationshipName + '__r' === relationshipName,
      );
      return { relationshipName, childSObject, field, cascadeDelete: info.type === 'MasterDetail' };
    }),
  };
}

test('install-smoke accepts matching describes and reports field, picklist, reference and relationship drift', () => {
  for (const drift of [false, true]) {
    const { ctx, artifacts, checks } = context();
    ctx.sfJson = (args) => {
      if (args.join(' ') === 'package installed list') return installed(packageId.slice(0, 15));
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
      if (args[1] === 'query')
        return { result: { records: [{ QualifiedApiName: 'wdn_Persona__c', InternalSharingModel: 'Edit' }] } };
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
    return {
      logs: Object.entries(ids)
        .map(([name, id]) => `|DEBUG|${name}=${id}`)
        .join('\n'),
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

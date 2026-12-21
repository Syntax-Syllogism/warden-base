import { BASE_PERMISSION_SETS, INTEGRATION, LEDGER_OBJECTS, MAINTENANCE, VIEWER } from '../lib/permissions.mjs';
import {
  deploySharingRules,
  PRIVATE_OBJECTS,
  READ_ONLY,
  READ_WRITE,
  retrieveOwnerRules,
  sharingModels,
} from '../lib/sharing.mjs';

// Salesforce skips AllUsers package grants on profiles whose user license cannot
// hold the package's custom permission (observed on 0.1.1.3, 2026-11-25).
export const NO_PACKAGE_GRANT_LICENSES = ['CSN_External_User', 'CSN_User', 'PID_FDC_FREE', 'PID_WCUSER'];

const expectedGrants = {
  AdminsOnly: () => ['System Administrator'],
  AllUsers: (profiles) =>
    profiles.filter((profile) => !NO_PACKAGE_GRANT_LICENSES.includes(profile.license)).map((profile) => profile.name),
};

async function checkSharing(ctx) {
  const { soqlLiteral } = ctx.lib;
  const models = sharingModels(ctx);
  const groups = ctx.soql(
    `SELECT DeveloperName, DoesIncludeBosses FROM Group WHERE Type = 'Regular' AND DeveloperName IN ('${READ_WRITE}', '${READ_ONLY}')`,
  );
  const rules = await retrieveOwnerRules(ctx);
  ctx.artifact('scenario/sharing.json', { models, groups, rules });
  for (const object of PRIVATE_OBJECTS) {
    ctx.check(
      `${object} internal sharing model is Private`,
      models.some((row) => row.QualifiedApiName === object && row.InternalSharingModel === 'Private'),
    );
  }
  for (const group of [READ_WRITE, READ_ONLY]) {
    ctx.check(
      `${group} exists with hierarchy access disabled`,
      groups.some((row) => row.DeveloperName === group && row.DoesIncludeBosses === false),
    );
  }
  for (const [object, entries] of Object.entries(rules)) {
    for (const [group, access] of [
      [READ_WRITE, 'Edit'],
      [READ_ONLY, 'Read'],
    ]) {
      ctx.check(
        `${object} shares ${READ_WRITE} records with ${group} at ${access}`,
        entries.some(
          (rule) =>
            rule.name === `${READ_WRITE}_To_${group.slice(4)}` &&
            rule.from === READ_WRITE &&
            rule.to === group &&
            rule.access === access,
        ),
      );
    }
  }
  const names = BASE_PERMISSION_SETS.map(soqlLiteral).join(', ');
  const permissions = ctx.soql(
    `SELECT Parent.Name, SobjectType, PermissionsRead, PermissionsEdit, PermissionsDelete, PermissionsViewAllRecords, PermissionsModifyAllRecords FROM ObjectPermissions WHERE Parent.IsOwnedByProfile = false AND Parent.Name IN (${names})`,
  );
  ctx.artifact('scenario/permission-set-object-permissions.json', permissions);
  const viewer = permissions.filter((row) => row.Parent.Name === VIEWER);
  ctx.check(
    'Base Viewer can read all six object types with no Edit',
    Object.keys(ctx.readContract().objects).every((object) =>
      viewer.some((row) => row.SobjectType === object && row.PermissionsRead && !row.PermissionsEdit),
    ),
  );
  const unexpectedViewAll = permissions.filter(
    (row) =>
      row.PermissionsViewAllRecords && !(row.Parent.Name === MAINTENANCE && LEDGER_OBJECTS.includes(row.SobjectType)),
  );
  ctx.check(
    'View All is limited to Ledger Maintenance on ledger objects',
    unexpectedViewAll.length === 0,
    JSON.stringify(unexpectedViewAll.map((row) => [row.Parent.Name, row.SobjectType])),
  );
  const modifyAll = permissions.filter((row) => row.PermissionsModifyAllRecords);
  const unexpectedModifyAll = modifyAll
    .filter((row) => row.Parent.Name !== MAINTENANCE || !LEDGER_OBJECTS.includes(row.SobjectType))
    .map((row) => [row.Parent.Name, row.SobjectType]);
  const missingModifyAll = LEDGER_OBJECTS.filter(
    (object) => !modifyAll.some((row) => row.Parent.Name === MAINTENANCE && row.SobjectType === object),
  );
  ctx.check(
    'Modify All is granted exactly to Ledger Maintenance on ledger objects',
    unexpectedModifyAll.length === 0 && missingModifyAll.length === 0,
    JSON.stringify({ unexpected: unexpectedModifyAll, missing: missingModifyAll }),
  );
  ctx.check(
    'Integration grants no ledger Delete',
    !permissions.some(
      (row) => row.Parent.Name === INTEGRATION && LEDGER_OBJECTS.includes(row.SobjectType) && row.PermissionsDelete,
    ),
  );
}

export default {
  name: 'install-security',
  description: 'Profile grants and object access',
  requires: { package: true, scratch: true, exclusive: true },
  identities: [],
  setup: (ctx) => ctx.checkVersion(),
  async run(ctx) {
    await deploySharingRules(ctx);
    await checkSharing(ctx);
    const { soqlLiteral } = ctx.lib;
    const profiles = ctx
      .soql('SELECT Name, UserLicense.LicenseDefinitionKey FROM Profile ORDER BY Name')
      .map((row) => ({ name: row.Name, license: row.UserLicense?.LicenseDefinitionKey ?? null }));
    const grants = ctx
      .soql(
        `SELECT Parent.Profile.Name, Parent.Name, Parent.IsOwnedByProfile FROM SetupEntityAccess WHERE SetupEntityId IN (SELECT Id FROM CustomPermission WHERE DeveloperName = ${soqlLiteral(MAINTENANCE)})`,
      )
      .map(({ Parent }) => ({
        profile: Parent.Profile?.Name ?? null,
        permissionSet: Parent.IsOwnedByProfile ? null : Parent.Name,
        ownedByProfile: Parent.IsOwnedByProfile,
      }));
    grants.sort((left, right) =>
      (left.profile ?? left.permissionSet).localeCompare(right.profile ?? right.permissionSet),
    );

    const objects = Object.keys(ctx.readContract().objects).map(soqlLiteral).join(', ');
    const access = ctx
      .soql(
        `SELECT Parent.Profile.Name, SobjectType, PermissionsRead, PermissionsCreate, PermissionsEdit, PermissionsDelete, PermissionsViewAllRecords, PermissionsModifyAllRecords FROM ObjectPermissions WHERE Parent.IsOwnedByProfile = true AND SobjectType IN (${objects})`,
      )
      .map(
        ({
          Parent,
          SobjectType,
          PermissionsRead,
          PermissionsCreate,
          PermissionsEdit,
          PermissionsDelete,
          PermissionsViewAllRecords,
          PermissionsModifyAllRecords,
        }) => ({
          profile: Parent.Profile.Name,
          object: SobjectType,
          read: PermissionsRead,
          create: PermissionsCreate,
          edit: PermissionsEdit,
          delete: PermissionsDelete,
          viewAll: PermissionsViewAllRecords,
          modifyAll: PermissionsModifyAllRecords,
        }),
      );
    access.sort((left, right) => left.profile.localeCompare(right.profile) || left.object.localeCompare(right.object));
    ctx.artifact('scenario/custom-permission-grants.json', grants);
    ctx.artifact('scenario/object-permissions.json', access);
    ctx.artifact('scenario/profiles.json', profiles);
    ctx.state.profiles = profiles;
    ctx.state.profileGrants = grants.filter((grant) => grant.ownedByProfile).map((grant) => grant.profile);
    ctx.metric('profiles', profiles.length);
    ctx.metric('profilesWithLedgerMaintenance', ctx.state.profileGrants.length);
  },
  verify(ctx) {
    const { profiles, profileGrants } = ctx.state;
    const expected = expectedGrants[ctx.securityType](profiles);
    const missing = expected.filter((profile) => !profileGrants.includes(profile));
    const unexpected = profileGrants.filter((profile) => !expected.includes(profile));
    const detail = { missing, unexpected };
    ctx.check(
      'Scratch org profile inventory is available',
      profiles.some((profile) => profile.name === 'System Administrator'),
    );
    ctx.check(
      `${ctx.securityType} Ledger Maintenance profile grants match`,
      !missing.length && !unexpected.length,
      JSON.stringify(detail),
    );
  },
};

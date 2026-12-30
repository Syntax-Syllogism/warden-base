# Installation

Warden Base is an unlocked second-generation Salesforce package with no namespace.
Use a Developer scratch org or a sandbox for a beta.

1. Find the build's record at `docs/evidence/releases/<version>/version.json`,
   where `<version>` is the package version, such as `0.1.0.2`. Copy its
   `subscriberPackageVersionId`, which starts with `04t`. The record also holds
   the source commit, the code coverage result and the install URL. If
   `docs/evidence/releases/` has no record, no beta exists yet; see
   [releases](releases.md).
2. Install as a Salesforce administrator. The CLI command installs for admins
   only so you can grant other users access through permission sets.

   ```bash
   sf package install --package "$WARDEN_BASE_04T" --target-org "$ORG_ALIAS" \
     --security-type AdminsOnly --wait 30 --publish-wait 10 --no-prompt --json
   ```

   This installation grants the System Administrator profile the
   [Ledger Maintenance custom permission](security.md#administrators-and-the-ledger-guard).
   Avoid `AllUsers`, which gives every profile the ledger guard bypass.

3. On the [GitHub release page](https://github.com/Syntax-Syllogism/warden-base/releases)
   for the installed version, download and extract the
   `warden-base-setup-<version>.zip` asset. For releases before 0.3.0 and
   unreleased builds, use the matching source checkout. Run this command from
   the extracted folder or checkout to deploy the owner-based sharing rules.

   ```bash
   sf project deploy start --source-dir sfdx-source/unpackaged \
     --target-org "$ORG_ALIAS" --wait 10 --concise --json
   ```

   The four standalone objects have Private defaults. Without the rules,
   access to another user's records requires a separate Salesforce grant, such
   as View All for reads. CLI writes can fail with insufficient record access
   or, for a persona upsert, a duplicate API name.

4. From the same folder, bootstrap access with the shipped
   [persona definitions](../personas/warden-base.personas.json).
   Before importing, give the System Administrator running the commands
   `wdn_Integration`, `wdn_Persona_Publisher`, and membership in
   `wdn_ReadWrite` (Setup > Public Groups). The two sets supply field access.
   Adding the bootstrap administrator to the group ensures that its records
   are shared.

   ```bash
   sf warden persona import --input personas/warden-base.personas.json \
     --target-org "$ORG_ALIAS" --json
   ```

   Save a `users.json` with the actual Salesforce usernames. Assign all the
   personas each user needs. The file also ships `warden_ledger_maintenance`,
   which adds `wdn_Ledger_Maintenance` and `wdn_ReadWrite`. Assign it only
   while correcting or purging ledger records; see
   [permissions and record integrity](security.md).

   ```json
   {
     "users": [
       { "Username": "operator@example.com", "personas": ["warden_operator"] },
       { "Username": "publisher@example.com", "personas": ["warden_publisher"] },
       { "Username": "viewer@example.com", "personas": ["warden_viewer"] }
     ]
   }
   ```

   Preview the permission set and group assignments, then apply them.

   ```bash
   sf warden provision --users-def users.json --external-id Username \
     --persona-source org --target-org "$ORG_ALIAS" --no-prompt --dry-run --json
   sf warden provision --users-def users.json --external-id Username \
     --persona-source org --target-org "$ORG_ALIAS" --no-prompt --json
   ```

   Add provisioning and scheduler users to `wdn_ReadWrite` before they create
   records. The rules share only records owned by `wdn_ReadWrite` members.
   Before removing a member, reassign their Warden records to another member
   so the records stay visible to operators and readers. See the [sharing model](security.md#sharing-model).

5. Before 1.0.0, minor releases may require reinstalling the package. Pin an
   exact version and review the [versioning rules](contract.md) before
   upgrading. If using the native extension, check its pinned dependency.

## Upgrading from 0.1.4

0.2.0 can't be installed over 0.1.4. Item Category and Action changed from
Text(80) to picklists, and Salesforce refuses that field type conversion on a
package upgrade ("Unsupported custom field type conversion attempted"). The
[0.1.5.1 upgrade evidence](evidence/2026-12-10-install-upgrade-4dd0095/README.md)
records the refusal.

To move an org from 0.1.4 to 0.2.0, export the Warden Base records you need,
complete the [uninstall prerequisites](#uninstall), uninstall 0.1.4 and install
0.2.0. Then deploy the sharing rules and bootstrap membership (steps 3 and 4).

Salesforce blocks uninstall while packaged permission sets are assigned to
users. The
[2026-12-11 ledger-lifecycle run](evidence/2026-12-11-ledger-lifecycle-94d8c05/README.md)
records Salesforce refusing the uninstall with:

> This permission set is assigned to one or more users. You can only delete
> permission sets that aren't assigned to users.

Uninstalling deletes the ledger records: reconciliation Runs, Items and
provisioned Grants. 0.2.0 doesn't import them.

## Uninstall

Salesforce refuses `sf package uninstall` while any packaged `wdn_` permission
set is assigned to a user. The uninstall stays blocked until those assignments
are gone. Remove these prerequisites in order before uninstalling:

1. Remove every `wdn_` permission-set assignment created by the persona
   bootstrap (step 4), including `wdn_Integration`, `wdn_Persona_Publisher`,
   `wdn_Ledger_Maintenance` and `wdn_Base_Viewer`. Remove them from the bootstrap
   administrator and from every provisioned user. You can clear them from each
   user's Permission Set Assignments in Setup, or query and delete the
   assignment records:

   ```bash
   sf data query --query "SELECT Id FROM PermissionSetAssignment WHERE PermissionSet.Name LIKE 'wdn_%'" \
     --target-org "$ORG_ALIAS" --json
   sf data delete record --sobject PermissionSetAssignment --record-id <ID> \
     --target-org "$ORG_ALIAS" --json
   ```

2. Remove all users from the `wdn_ReadWrite` and `wdn_ReadOnly` persona public
   groups, including the bootstrap administrator added in step 4. Open each
   Public Group in Setup and remove its members, or query and delete the
   membership records:

   ```bash
   sf data query --query "SELECT Id FROM GroupMember WHERE GroupId IN (SELECT Id FROM Group WHERE DeveloperName IN ('wdn_ReadWrite', 'wdn_ReadOnly'))" \
     --target-org "$ORG_ALIAS" --json
   sf data delete record --sobject GroupMember --record-id <ID> \
     --target-org "$ORG_ALIAS" --json
   ```

3. Remove the unpackaged owner-based sharing rules deployed in step 3 with a
   destructive deployment for the individual `SharingOwnerRule` entries on the
   four standalone objects. Save an empty `package.xml` and this `destructiveChanges.xml` in a
   temporary directory:

   ```xml
   <?xml version="1.0" encoding="UTF-8"?>
   <Package xmlns="http://soap.sforce.com/2006/04/metadata">
     <version>67.0</version>
   </Package>
   ```

   ```xml
   <?xml version="1.0" encoding="UTF-8"?>
   <Package xmlns="http://soap.sforce.com/2006/04/metadata">
     <types>
       <members>wdn_Persona__c.wdn_ReadWrite_To_ReadOnly</members>
       <members>wdn_Persona__c.wdn_ReadWrite_To_ReadWrite</members>
       <members>wdn_Persona_Assignment__c.wdn_ReadWrite_To_ReadOnly</members>
       <members>wdn_Persona_Assignment__c.wdn_ReadWrite_To_ReadWrite</members>
       <members>wdn_Provisioned_Grant__c.wdn_ReadWrite_To_ReadOnly</members>
       <members>wdn_Provisioned_Grant__c.wdn_ReadWrite_To_ReadWrite</members>
       <members>wdn_Reconciliation_Run__c.wdn_ReadWrite_To_ReadOnly</members>
       <members>wdn_Reconciliation_Run__c.wdn_ReadWrite_To_ReadWrite</members>
       <name>SharingOwnerRule</name>
     </types>
     <version>67.0</version>
   </Package>
   ```

   ```bash
   sf project deploy start --manifest package.xml \
     --pre-destructive-changes destructiveChanges.xml \
     --target-org "$ORG_ALIAS" --wait 10 --concise --json
   ```

4. Run the uninstall:

   ```bash
   sf package uninstall --package "$WARDEN_BASE_04T" --target-org "$ORG_ALIAS" \
     --wait 30 --no-prompt --json
   ```

   Uninstalling deletes the ledger records: reconciliation Runs, Items and
   provisioned Grants. The [December 25, 2026 scratch-org run](evidence/2026-12-25-uninstall-removal-37d0920-2/README.md)
   verified this teardown on Warden Base 0.3.0.1. It confirmed that Run, Item
   and Grant records existed immediately before uninstall and that the package
   and all three objects were absent afterward.

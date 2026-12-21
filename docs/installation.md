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
uninstall 0.1.4 and install 0.2.0. Then deploy the sharing rules and bootstrap
membership (steps 3 and 4). Uninstalling deletes the ledger records:
reconciliation Runs, Items and provisioned Grants. 0.2.0 doesn't import them.

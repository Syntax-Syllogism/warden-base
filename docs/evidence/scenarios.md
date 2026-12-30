# Package evidence scenarios

Use a commit that contains the contract for the target release. See the
[evidence catalog](README.md) for recorded runs.

## Install smoke

Install the requested version, deploy the unpackaged rules and bootstrap the
fixture users with the shipped personas. Verify the installed `04t`, four permission
sets, and Ledger Maintenance custom permission. Compare the six subscriber
object describes with [contract.json](../../contract.json). Record missing or
changed fields, field types, required and read-only expectations, lengths,
uniqueness, case sensitivity, restricted-picklist flags, reference targets,
active picklist values, child relationships, and validation-rule active flags
or condition formulas in `scenario/contract-diff.json`.

The publisher attempts a duplicate component insert with a differently cased
reference. The integration user attempts a duplicate assignment insert with
an org-only grant for assignment creation and User field edits. Both inserts
must return `DUPLICATE_VALUE`. After the grant is removed, Integration
reactivates the revoked assignment and verifies that the record ID and key
stay the same.

The publisher upserts a persona by external API name and inserts two
components. The scratch admin creates an active assignment. The integration
user inserts a run, an item, and a grant, then revokes the assignment. The
harness checks that the publisher lacks Grant create access and that a Run
delete reaches and is rejected by the ledger guard. CLI-shaped writes use
user-mode DML. The trigger probe uses system-mode DML under the integration
identity because Integration does not grant Run Delete. The fixture IDs go
in `scenario/smoke.json`.

## Install upgrade

```bash
npm run org:evidence -- --scenario install-upgrade --package 04tfj000000n3O9AAI --upgrade-from 04tfj000000mt2DAAQ
```

Install the predecessor from `--upgrade-from`, exercise the smoke writes, and
capture record IDs for all six objects. Deploy the rules and bootstrap personas
before exercising writes against a version with Private defaults. Install the target from `--package`
in the same org. This scenario runs alone on its own freshly created scratch org
and rejects `--org`. Verify the target version, record IDs, and schema against the
contract. Attempt a protected edit to a pre-upgrade Grant and repeat the smoke
writes. Use a promoted predecessor, such as 0.1.0.2 in the example above. An
explicit Salesforce refusal to upgrade a beta or convert the field types in
0.1.5 is recorded as **blocked**. Install smoke covers a clean install.

## Ledger lifecycle

Use an `AdminsOnly` install (either a disposable scratch org passed with `--org`
or the shared fresh-install org, running after `install-smoke` and
before `uninstall-removal`). Deploy the rules and bootstrap the Integration
and Base Viewer users through the shipped personas. Against admin-owned
records, compare the Integration writer, an Integration user outside both
groups, and the Read Only member. Verify that the outsider can edit its own
Run and that neither group sees that Run.

As the integration user, confirm that ordinary
Grant edits and Grant, Run, and Item deletes are blocked. Check that the first
paired revocation stamp and Run and Item updates succeed, and that a second
stamp or clearing the stamp is blocked. The guard and sharing checks read the
stored values and debug markers returned by anonymous Apex, so a failed DML
call or unchanged value fails the check.

Temporarily assign Ledger Maintenance to the non-admin user outside both
groups. Use that identity to purge the Integration user's Grant and then Run,
using object-level Modify All. Confirm that the Run's master-detail Item was
removed and verify maintenance permission removal. The scenario then checks that the
System Administrator can delete a Grant because the `AdminsOnly` install
grants the profile Ledger Maintenance. The extension's 2026-10-19 evidence
used a source deployment and observed a blocked administrator delete.

With a Run and Item still present, attempt the package uninstall last without
removing the bootstrap assignments, group memberships or sharing rules. This
scenario keeps the refusal-path coverage. The artifact records whether
Salesforce refused the uninstall and retained the package; the successful
teardown and uninstall path is covered by
[Uninstall removal](#uninstall-removal). It includes the Salesforce response.

## Uninstall removal

```bash
npm run org:evidence -- --scenario uninstall-removal --package 04tfj000000n3O9AAI
```

Use an `AdminsOnly` install. This scenario accepts `--org <alias>` and runs
last on the shared fresh-install org after `install-security`,
`install-smoke`, and `ledger-lifecycle`. Deploy the sharing rules,
bootstrap the Integration and Base Viewer personas, and seed a populated Run,
Item and Grant. Then remove the persona permission-set assignments, the persona
public-group memberships, the org-only probe permission sets
(`Warden_Evidence_Delete_Probe` and `Warden_Evidence_Assignment_Create_Probe`,
along with any leftover assignments on them), and the deployed unpackaged
sharing rules before running `sf package uninstall`. Require the uninstall
outcome to be `uninstalled`, the package to be absent, and the populated Run,
Item and Grant objects to be gone from `EntityDefinition`. A refused or failed
uninstall records a failed check and a nonzero exit code.

## Install security

```bash
npm run org:evidence -- --scenario install-security --package 04tfj000000n3O9AAI
npm run org:evidence -- --scenario install-security --package 04tfj000000n3O9AAI --security-type AllUsers
```

This scenario accepts `--org <alias>` and runs first on the shared
fresh-install org before test users or probe permission sets are
created. Use a separate fresh scratch org for each `--security-type`. The
scenario deploys and retrieves the sharing
rules, checks the Private defaults and group configuration, and checks package
permissions for broad record access and Integration ledger Delete. It checks
that Ledger Maintenance grants Modify All on all three ledger objects and
that these are the only Modify All grants among the shipped permission sets.
It records the profile-owned and
permission-set grants for the Ledger Maintenance custom permission and the
profile-level object permissions for all six packaged objects. The check
expects only System Administrator under `AdminsOnly`. Under `AllUsers` it
expects every profile except those on Chatter Free, Chatter External,
Force.com - Free and Work.com Only licenses. Salesforce doesn't apply the
package grant to those (33 of 38 scratch-org profiles on 0.1.1.3). The
scenario saves the profile and license inventory in `scenario/profiles.json`. The summary includes observed profile
counts and identifies missing or unexpected grants.

# Development

## Requirements

- Node.js 22 for local development and the CI checks. The npm contract
  publish job uses Node 24 for npm trusted publishing.
- `npm ci`, which installs the dependencies pinned in `package-lock.json`.
- [`tool-versions.json`](../tool-versions.json) is the single source for the
  Node (including Node 24 for npm publish), Java, `afmt` and its checksum,
  Salesforce CLI and Code Analyzer pins below. The CI workflows read it, and
  the CI workflow test checks these versions against this doc and the
  workflows.
- `zip` and `unzip` for the setup bundle script and its test. The script
  fails with a clear message when `zip` is missing; the test skips on Windows.
- The Apex Execution Runtime (`aer`) for the local Apex tests. CI doesn't
  install it; the `scratch-org` job runs the Apex suite instead.
- `afmt` v1.1.0 on `PATH` for the Apex formatting check. CI installs it.
  Locally, the pre-commit hook needs it too: lint-staged runs
  `afmt -c .afmt.toml --write` on staged `.cls` and `.trigger` files, next to
  Prettier and markdownlint. `npm ci` installs the hook (husky).
- The Salesforce CLI (`sf`) for scratch-org tests. CI pins it to 2.158.7.
  Static analysis also uses the CLI, Code Analyzer v5.13.0, and Java 17.
- Maintainers use a globally installed, version-pinned CLI to run `npm run org:evidence`:
  `@syntax-syllogism/sf-project-evidence@0.4.0`, the `evidenceCli` pin in `evidence.config.mjs`.
  See the [org evidence catalog](evidence/README.md).

## Local gate

`node scripts/gate.mjs` runs these checks in order.

1. `npm ci`, only when `node_modules` is missing.
2. `npm test` runs Prettier, markdownlint, the metadata, analyzer runner, CI
   workflow, contract package, and setup bundle tests, `contract:check`, and
   `npm run test:org` with mocked Salesforce CLI responses. The CI workflow
   test uses Bash and a simulated CLI and parses both workflows with `yaml` to
   guard their pins, job permissions, and fork-PR condition. The contract
   package test checks that the publish job installs dependencies and runs
   `contract:check` before staging the package, checks the staged npm package,
   and runs its publish step against a fake `npm`. The setup bundle test builds
   the ZIP, inspects its contents, and checks the missing-`zip` error. The
   metadata test is `scripts/test/object-model.test.mjs`.
3. `npm run format:apex:check` for Apex formatting.
4. `npm run analyze` for static analysis. The local gate skips this check if
   the Salesforce CLI or its Code Analyzer plugin is absent.
5. `npm run test:apex` to run `aer test sfdx-source/base`.

Pass `--skip-apex` to skip step 5. CI's `fast-gate` job does so because AER is
licensed for local development only. The Apex suite then runs on your machine
and in CI's `scratch-org` job. Run `npm run gate` locally before merging.

The gate never needs an org or Dev Hub secrets. Keep it that way so that it
runs on any machine without credentials.

`npm run format:apex` rewrites Apex files with `afmt`, including braces around
single-statement `if`, `else`, `for`, and `while` bodies.

`npm run analyze` scans `sfdx-source/` and `scripts/` with the Recommended
rules in `code-analyzer.yml`. It fails on violations of any severity or engine
errors and writes `code-analyzer-results.json` for inspection. Run it directly
to get the scan without the local skip; it fails if `sf` or the plugin is
missing. It is the one `runSf` call in `scripts/` that passes `{ json: false }`,
so the scan prints its table instead of JSON.

`code-analyzer.yml` has three overrides. Each one states its reason in a
comment, either in `code-analyzer.yml` or in the file it names.

- `ClassNamingConventions` is disabled and replaced by
  `WardenClassNamingConventions` in `config/code-analyzer-pmd.xml`, which
  accepts the `wdn_` prefix.
- ESLint uses Node globals and module syntax for `scripts/**/*.mjs`, and turns
  off three LWC platform rules that don't apply to Node scripts. Both are set in
  `config/code-analyzer-eslint.config.mjs`.
- CPD scans only `.js` and `.cjs` files, because its lexer can't read the
  shebangs in the `.mjs` scripts.

Any new override needs a comment that gives its reason, beside the entry in
`code-analyzer.yml` or in the file it names.

## Apex code

- Triggers delegate to handlers in
  `sfdx-source/base/main/classes/services/`, such as
  `wdn_AssignmentRegrantHandler`, `wdn_BusinessKeyHandler`,
  `wdn_OperationalRecordGuard` or `wdn_PersonaComponentLockHandler`. Put new
  logic in a handler, not in the trigger.
- Pass the operation to a handler as a `System.TriggerOperation`, not as a
  Boolean. `wdn_OperationalRecordGuard.ledger` does this.
- Apex metadata uses the project's API version. At 67.0, database operations
  default to user mode. The persona component handler explicitly locks parent
  rows in system mode with `without sharing` so the lock applies regardless of
  the caller's access. Salesforce disallows `ORDER BY` in a locking query.
- Brace every single-statement `if`, `else`, `for` and `while` body.
  `.afmt.toml` sets `wrap_single_statements`, so `npm run format:apex` adds the
  braces, and `npm run format:apex:check` fails on an unbraced body.
- Prefix every top-level class and trigger with `wdn_`. The names are part of
  the contract.

### Persona business keys

Before insert and update, the triggers overwrite the assignment and component
keys. `wdn_Assignment_Key__c` joins the 18-character User and Persona IDs
with a colon. The key stays the same when the assignment changes status.
Reactivate a revoked or inactive assignment by updating the existing row.

`wdn_Component_Key__c` joins the 18-character Persona ID, Type, and SHA-256
hex digest of the trimmed, lowercased Reference with colons. The digest keeps
the key length fixed at 18 + 1 + the Type length + 1 + 64 characters, which
fits the 255-character field for every current Type value. Both keys use
case-insensitive unique external ID fields. Omit them from writes.
Rows created before the fields were installed receive their keys on their
next update.

The trigger rejects later duplicates in a trigger batch with a readable
record error. The database index also rejects collisions with another stored
row, including concurrent writes. Treat `DUPLICATE_VALUE` for either key
field as “already exists” and tell the caller which assignment or component
they tried to write.

## Apex tests

- Give every test method at least one assertion, using `System.assert` or
  `System.assertEquals`. For a DML call that should fail, pass `false` to the
  `Database` method, then assert on `isSuccess()` and the error message, as
  `wdn_OperationalRecordGuardTest` does.
- Every test method that asserts permission, FLS or CRUD behaviour
  runs those assertions inside `System.runAs(user)`. Insert the user before the
  call and assign its permission sets explicitly. Setup DML can stay outside
  `runAs`. Never run the assertions as the running admin.
- Build test users with `wdn_TriggerTestUsers.minimalAccessUser(alias)`. It
  uses the Minimum Access - Salesforce profile and falls back to a non-admin
  Salesforce profile without Modify All Data. Don't use a System Administrator
  profile as a test operator, because an AdminsOnly install grants that profile
  Ledger Maintenance. Don't grant Modify All Data in test fixtures either.
- Keep the local Apex suite at or under 100 test methods, the limit for an
  unlicensed AER install.

## CI

`.github/workflows/ci.yml` runs on pull requests targeting `master` and on
manual dispatch.

- `fast-gate` verifies the `afmt` download and runs `scripts/gate.mjs`.
  It passes `--skip-apex`: AER is licensed for local development only, so
  this job leaves Apex tests to the scratch-org job.
- `code-analyzer` installs Java, the Salesforce CLI, and Code Analyzer and
  requires `npm run analyze` to pass.
- `scratch-org` runs after `fast-gate` on manual dispatch and on pull requests
  from this repository. When `DEVHUB_SFDX_AUTH_URL` is set, the job logs in and
  runs the Apex suite with a temporary home directory, then logs out and
  removes that directory when the step exits. Otherwise it logs a notice and
  skips the scratch-org tests.

## Scratch-org tests

`node scripts/run-apex-tests.mjs` creates a one-day scratch org from
`config/project-scratch-def.json`. It deploys `sfdx-source/base`, runs the local
Apex tests, and then deletes the org. The Dev Hub alias comes from
`DEVHUB_ALIAS` and defaults to `devHub`. Every `sf` call the script makes goes
through `runSf` in `scripts/sf.mjs`, which adds `--json`. Scripts that call `sf`
should use it too, rather than spawning `sf` directly.

`npm run org:evidence` needs an authenticated Dev Hub to create its scratch
org. See [org evidence](evidence/README.md) for package verification commands.

## Reconciliation Item vocabulary

Category is a restricted picklist. Both the CLI and the extension write the
values below. Older extension rows can still hold legacy values such as
`PermissionSetLicense` and `UserLogin`. These rows remain as ledger history.
Only Ledger Maintenance can delete Item rows. Integration can edit them, and
saving a row with a legacy Category requires selecting a supported value.

| Category                 | Meaning                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------ |
| `Permission Set`         | A permission set assignment.                                                         |
| `Permission Set Group`   | A permission set group assignment.                                                   |
| `Public Group`           | A public group membership.                                                           |
| `Queue`                  | A queue membership.                                                                  |
| `User`                   | A user or user access lifecycle operation.                                           |
| `Related`                | A related-record operation. For CLI writes, Detail begins with the SObject API name. |
| `Persona Assignment`     | A user's assignment to a persona.                                                    |
| `Permission Set License` | A permission set license assignment.                                                 |

Action is unrestricted so writers can introduce new actions. These known values
use the writers' exact spelling and case. The CLI leaves Action blank for
standalone errors and rows with no action.

| Action                          | Meaning                                                         |
| ------------------------------- | --------------------------------------------------------------- |
| `activated`                     | Reactivated a user.                                             |
| `addedPublicGroupMember`        | Added public group membership.                                  |
| `addedQueueMember`              | Added queue membership.                                         |
| `alreadyAbsent`                 | Found the target access already absent.                         |
| `assignedPermissionSet`         | Assigned a permission set.                                      |
| `assignedPermissionSetGroup`    | Assigned a permission set group.                                |
| `backfillLedger`                | Recorded access already present in the org in the grant ledger. |
| `created`                       | Created a user.                                                 |
| `Deactivate`                    | Deactivated a user as part of offboarding.                      |
| `Freeze`                        | Froze a user login as part of offboarding.                      |
| `keptByOtherPersona`            | Retained target access required by another persona.             |
| `related`                       | Planned or attempted a related-record operation.                |
| `removedPermissionSet`          | Removed a permission set assignment.                            |
| `removedPermissionSetGroup`     | Removed a permission set group assignment.                      |
| `removedPublicGroupMember`      | Removed public group membership.                                |
| `removedQueueMember`            | Removed queue membership.                                       |
| `revokeAssignment`              | Revoked a persona assignment.                                   |
| `unfrozen`                      | Unfroze a user login.                                           |
| `unmanaged`                     | Reported access outside reconciliation management.              |
| `unresolved`                    | Reported a component whose target could not be resolved.        |
| `updated`                       | Updated a user.                                                 |
| `wouldActivate`                 | Planned to reactivate a user.                                   |
| `wouldAddPublicGroupMember`     | Planned to add public group membership.                         |
| `wouldAddQueueMember`           | Planned to add queue membership.                                |
| `wouldAssign`                   | Planned to grant target access.                                 |
| `wouldAssignPermissionSet`      | Planned to assign a permission set.                             |
| `wouldAssignPermissionSetGroup` | Planned to assign a permission set group.                       |
| `wouldCreate`                   | Planned to create a user.                                       |
| `wouldRemove`                   | Planned to remove target access.                                |
| `wouldRemovePermissionSet`      | Planned to remove a permission set assignment.                  |
| `wouldRemovePermissionSetGroup` | Planned to remove a permission set group assignment.            |
| `wouldRemovePublicGroupMember`  | Planned to remove public group membership.                      |
| `wouldRemoveQueueMember`        | Planned to remove queue membership.                             |
| `wouldUnfreeze`                 | Planned to unfreeze a user login.                               |
| `wouldUpdate`                   | Planned to update a user.                                       |

## Run counts and status

The writer stores Planned, Applied, Error and Unmanaged as snapshots of the run.
Summary logging can create a Run with no Items, so rolling up Items would lose
the summary counts. Each count can be blank or non-negative, and the
`wdn_Counts_Non_Negative` validation rule rejects negative values. Writers count
different units across modes, and the extension can report errors for Items
that are outside its Planned count, so the counts have no ordering rule such as
Applied + Error ≤ Planned.

Status (`wdn_Status__c`) is the optional, writer-set outcome of an apply:

| Status    | Meaning                                                                                   |
| --------- | ----------------------------------------------------------------------------------------- |
| `Applied` | The apply finished and returned results. Error Count still records any per-item failures. |
| `Aborted` | The apply stopped before returning results. Changes made before the stop can remain.      |

A writer updated to set Status records an aborted apply as `Aborted` and does not
add the abort to Error Count. Warden CLI versions without Status support leave it
blank and record an aborted apply as Error Count 1, which looks the same in that
count as one per-item failure. This legacy behavior continues during rollout
until callers upgrade to a CLI version that writes Status, and existing Runs are
not backfilled.

Status has no default. It stays blank while an apply is in progress, and on Runs
whose writer does not set it, including Runs created before the field existed. A
blank Status therefore does not mean that an apply succeeded. The picklist is
unrestricted.

## Testing record sharing

Use live [org evidence](evidence/scenarios.md) to verify access granted by the
deployed owner-based sharing rules. Exercise both `wdn_ReadWrite` and
`wdn_ReadOnly` using records owned by another user.

For a development scratch org using source, deploy `sfdx-source/base` first
and then `sfdx-source/unpackaged`. Follow the
[persona bootstrap](installation.md) before running cross-owner writes.

## Changing metadata

- Regenerate `contract.json` with `npm run contract:generate` after changing
  metadata or the package version. `npm test` fails while the file is stale,
  and `contract:check` also fails when the package version matches a promoted
  row in [releases](releases.md#promotion). Raise `versionNumber` in
  `sfdx-project.json` after promotion. The contract records each field's
  `required` and schema `readOnly` expectations, text `length`, `unique`,
  `externalId`, `caseSensitive` and `restrictedPicklist` constraints, plus
  each object's `validationRules`.
  Fields exposed read-only by the permission-set field permissions, such as the
  trigger-maintained assignment and component keys, also record
  `readOnlyByPermissionSet: true`. The org check compares the schema and picklist
  expectations with the describe result and the validation rules with the
  Tooling API; it does not compare `readOnlyByPermissionSet` against
  `updateable`.
- `scripts/test/object-model.test.mjs` lists the expected field API names for
  each object. When you add or remove a field, update that list in the same
  change, and place the field on its object's layout. The test fails for any
  custom field that is missing from a layout. Its `expectedRelatedLists` map
  names the related lists each layout must have. On the Provisioned Grant,
  Reconciliation Run and Reconciliation Item layouts, each field must be
  `Readonly`, or `Required` when it is required in metadata or by an active
  `ISBLANK(<field>)` validation rule. Every layout needs
  a System Information section with `CreatedById` and `LastModifiedById`. See
  [object model](object-model.md#using-the-warden-base-app).
- The same test file also couples metadata to this doc. The Component and
  Grant Type fields must list the same four values in the same order. The
  Item Action field values must match the rows of the
  [Action table](#reconciliation-item-vocabulary) in the same order. Keep one
  row per value, with letters only in the value, and keep a blank line after
  the table. Update the table in the same change as the field.
- The same test file fails when a base file names an extension-only API name.
  It also checks that fields marked Required on layouts are required in
  metadata or by such a validation rule, that no User lookup uses Restrict or
  Cascade (packaging rejects both), and that all Apex metadata matches the project's API version.
  It also checks the exact object access of the four permission sets. When you
  change a permission set, update its expectation there. It fails as well if
  any `*.permissionset-meta.xml` under `sfdx-source/` enables `ModifyAllData`,
  `ViewAllData`, `ModifyMetadata` or `CustomizeApplication`. See
  [security](security.md#broad-permissions).
- Salesforce allows 20 history-tracked fields per object. The test checks
  `wdn_Provisioned_Grant__c` against that limit.

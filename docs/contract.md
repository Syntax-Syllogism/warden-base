# The Warden Base contract

[contract.json](../contract.json) describes the six objects' field types,
lengths, picklist values, lookup targets and child relationships. Every field
records a `required` expectation and a schema `readOnly` expectation. Text
fields record their maximum `length` when one is declared in field metadata.
Unique fields are marked `unique: true`, external IDs `externalId: true`, and the
case-insensitive business keys also record `caseSensitive: false`. Picklists
record `restrictedPicklist`, so the Category and Component/Grant Type values are
restricted while Action is unrestricted. Fields that the permission sets expose
read-only, such as the trigger-maintained assignment and component keys, record
`readOnlyByPermissionSet: true`; that marker is derived from the permission-set
field permissions, not from the schema. Each object lists its validation rules
under `validationRules` with the active flag, affected fields and normalized
condition formula, including the Run counts non-negative rule. The contract
also lists the object-level CRUD grants of the four permission sets. The version
comes from `versionNumber` in `sfdx-project.json`, without the fourth build
segment.

The org check compares those expectations with the installed describe result:
`required` against `nillable` (a checkbox is not nillable but has a default, so
it is not required), `readOnly` against `updateable`, and `unique`,
`externalId`, `length`, `caseSensitive` and `restrictedPicklist` against their
describe properties. It does not compare `readOnlyByPermissionSet` against
`updateable`. It also queries the Tooling API `ValidationRule` records and
compares the active flag and condition formula for each listed rule. The
AutoNumber names are read-only in the schema. A master-detail parent that can't
be reassigned is also `readOnly`: set it on insert and leave it out of updates.
Other custom fields are updateable. A persona's text `Name` is not `required`,
because Salesforce fills a blank one with the record ID. The
trigger-maintained assignment and component keys are marked `externalId: true`
and `readOnlyByPermissionSet: true`, while writable `wdn_Persona__c.wdn_Api_Name__c`
is an external ID without that marker. Omit the trigger-maintained keys from
write payloads.

Run `npm run contract:generate` after changing metadata or its package version.
`npm run contract:check` verifies that the generated file matches the metadata
and that the version is not already listed in the [promotion
table](releases.md#promotion). `npm test` runs the same check, so a stale file
or promoted version fails the gate. Each GitHub release includes the contract
from its tagged source tree.

Public releases also publish the same file to npm as
[`@syntax-syllogism/warden-base-contract`](https://www.npmjs.com/package/@syntax-syllogism/warden-base-contract),
using the version inside `contract.json`. Consumers can load it from
`@syntax-syllogism/warden-base-contract/contract.json`.

Before 1.0.0, breaking changes may ship in a minor version, including changes
that require uninstalling and reinstalling the package. Pin an exact version
and read the [changelog](../CHANGELOG.md) before upgrading.

Starting with 1.0.0, adding fields or permissions is a minor change. Removing
or renaming fields, changing field types, or narrowing permissions is a major
change. Compatible fixes without contract additions are patch changes.

The CLI's Salesforce API calls depend on the published contract. Check its
release notes for the supported contract version before installing or upgrading
the package. The extension pins the exact Warden Base `04t` in its
`sfdx-project.json` package dependencies. To update the pin, select a new build
from the release evidence and verify the extension against it before releasing.

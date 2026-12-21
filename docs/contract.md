# The Warden Base contract

[contract.json](../contract.json) describes the six objects' field types,
picklist values, lookup targets and child relationships. It marks required
custom fields and master-detail relationships with `required: true`. It also lists the
object-level CRUD grants of the four permission sets. The version comes from
`versionNumber` in `sfdx-project.json`, without the fourth build segment.

The trigger-maintained assignment and component external IDs are informational
and marked `readOnly: true`. Omit them from write payloads.

Run `npm run contract:generate` after changing metadata or its package version.
`npm run contract:check` verifies that the generated file matches the metadata.
`npm test` runs the same check, so a stale file fails the gate. Each GitHub
release includes the contract from its tagged source tree.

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

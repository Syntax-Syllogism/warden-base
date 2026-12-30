# Releases and beta records

Warden Base is an unlocked second-generation package. New versions are created
as unpromoted betas. A beta can be installed for testing but isn't released.

## Versions

See `versionNumber` in [sfdx-project.json](../sfdx-project.json) for the next build.
When Salesforce creates a version, it replaces `NEXT` with the build number,
such as `0.1.0.2`. The contract's `version` uses the first three segments. See
[contract](contract.md). Raise `versionNumber` after each promotion: `npm run
contract:check` and `npm test` fail while the package version matches a row in
the [promotion table](#promotion).

## Beta records

Each beta has a `docs/evidence/releases/<version>/version.json` record with its
subscriber package version ID (starts with `04t`), alias, source commit, code
coverage and beta install URL.

## CI workflow

`.github/workflows/publish.yml` runs when a GitHub release is published, in two
jobs. The `attach-contract` job checks out the release commit, runs
`contract:check`, verifies that the release tag matches the contract version
after removing an optional leading `v`, and uploads `contract.json` and
`warden-base-setup-<version>.zip` to that release.
The ZIP uses the contract version and includes the sharing rules, personas,
and Salesforce project configuration needed for [installation](installation.md).
Existing assets with the same names are replaced.

The `publish-contract-package` job runs only on the public repository and
publishes
[`@syntax-syllogism/warden-base-contract`](https://www.npmjs.com/package/@syntax-syllogism/warden-base-contract)
with npm trusted publishing and provenance. It installs the pinned dependencies
and runs `contract:check` before staging the package, then checks that the
contract has a stable version and the expected structure. It also checks the
release tag and skips publication if that version already exists on npm.

## Promotion

Maintainers promote the package in Salesforce before publishing the matching
source release. The release marks the version record as released, adds a row
to the table below and lists the package under the matching changelog heading.

| Version               | 04t                  | Promoted   | Public release                                                                | Install evidence                   |
| --------------------- | -------------------- | ---------- | ----------------------------------------------------------------------------- | ---------------------------------- |
| 0.1.0 (build 0.1.0.2) | `04tfj000000mt2DAAQ` | 2026-11-22 | [v0.1.0](https://github.com/Syntax-Syllogism/warden-base/releases/tag/v0.1.0) | [Catalog](evidence/README.md#0102) |
| 0.1.1 (build 0.1.1.3) | `04tfj000000n3O9AAI` | 2026-11-23 | [v0.1.1](https://github.com/Syntax-Syllogism/warden-base/releases/tag/v0.1.1) | [Catalog](evidence/README.md#0113) |
| 0.1.4 (build 0.1.4.1) | `04tfj000000qIyXAAU` | 2026-12-07 | [v0.1.4](https://github.com/Syntax-Syllogism/warden-base/releases/tag/v0.1.4) | [Catalog](evidence/README.md#0141) |
| 0.2.0 (build 0.2.0.1) | `04tfj000000suZtAAI` | 2026-12-15 | [v0.2.0](https://github.com/Syntax-Syllogism/warden-base/releases/tag/v0.2.0) | [Catalog](evidence/README.md#0201) |
| 0.3.0 (build 0.3.0.1) | `04tfj000000uCzNAAU` | 2026-12-21 | [v0.3.0](https://github.com/Syntax-Syllogism/warden-base/releases/tag/v0.3.0) | [Catalog](evidence/README.md#0301) |
| 0.4.0 (build 0.4.0.1) | `04tfj000000vaRlAAI` | 2026-12-30 | [v0.4.0](https://github.com/Syntax-Syllogism/warden-base/releases/tag/v0.4.0) | [Catalog](evidence/README.md#0401) |
| 0.5.0 (build 0.5.0.1) | `04tfj000000wBMTAA2` | 2026-12-30 | [v0.5.0](https://github.com/Syntax-Syllogism/warden-base/releases/tag/v0.5.0) | [Catalog](evidence/README.md#0501) |

## Evidence

Each record ties a `04t` to its source commit and its code coverage result.
The [org evidence catalog](evidence/README.md) lists the latest run for each
scenario and shows the available evidence for each package build. The Install
evidence column links to the matching build. Use a clean, passing install
smoke, upgrade, ledger lifecycle, uninstall removal, and AdminsOnly install
security run for the exact build when verifying a release.
Consumers, including the extension's pin, should use the record to check a
build before they depend on it. See [installation](installation.md) and
[contract](contract.md).

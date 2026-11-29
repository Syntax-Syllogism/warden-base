# Releases and beta records

Warden Base is an unlocked second-generation package. New versions are created
as unpromoted betas. A beta can be installed for testing but isn't released.

## Versions

`sfdx-project.json` sets `versionNumber` to `0.1.1.NEXT` for the next build.
When Salesforce creates a version, it replaces `NEXT` with the build number,
such as `0.1.0.2`. The contract's `version` uses the first three segments. See
[contract](contract.md).

## Create a beta

Cut betas with the `publish` release tool (`sf2gp` adapter, configured in
`release.config.mjs`), from a clean commit on `origin/master` with the Dev Hub
authenticated as `devHub` (or set `DEVHUB_ALIAS`):

```bash
publish sf beta --dry-run   # checks, then prints the sf commands
publish sf beta
```

It checks that the version numbers agree, runs `sf package version create`
for `warden-base` with `--installation-key-bypass` and `--code-coverage`, and
writes `docs/evidence/releases/<version>/version.json`: the
`subscriberPackageVersionId` (starts with `04t`), alias, commit, code coverage
and beta install URL. It commits that record and `sfdx-project.json` on a new
`release/beta-<version>` branch, and never pushes or promotes. With
`--no-branch`, the changes stay uncommitted. Commit the record through a pull
request.

`publish sf check` checks the version numbers without a Dev Hub login.

## CI workflow

`.github/workflows/publish.yml` runs when a GitHub release is published. It
checks out the release commit, runs `contract:check`, and uploads
`contract.json` to that release. An existing asset with the same name is
replaced.

## Promotion

Creating a beta doesn't promote it. A promoted (released) version is a separate,
manual step that these workflows don't perform.

Promote with `sf package version promote --package <04t> -v <devhub> --json`,
then release the source with
`publish -m "feat: release <version>" --package <04t> --push-public` (run it
with `--dry-run` first). `publish` confirms the promotion, takes the bump from
the package version, sets `released` in its record, adds its row to the table
below, and lists it under the matching changelog heading. If a release fails
after promotion, `publish sf record <04t>` records it in the working tree;
commit that before running `publish --package` again. After a promotion, raise
`versionNumber` in `sfdx-project.json` (for example to `0.1.1.NEXT`) before the
next build, because Salesforce rejects new builds of a released version number.
Regenerate `contract.json` in the same change.

| Version               | 04t                  | Promoted   | Public release                                                                | Install evidence                   |
| --------------------- | -------------------- | ---------- | ----------------------------------------------------------------------------- | ---------------------------------- |
| 0.1.0 (build 0.1.0.2) | `04tfj000000mt2DAAQ` | 2026-11-22 | [v0.1.0](https://github.com/Syntax-Syllogism/warden-base/releases/tag/v0.1.0) | [Catalog](evidence/README.md#0102) |
| 0.1.1 (build 0.1.1.3) | `04tfj000000n3O9AAI` | 2026-11-23 | [v0.1.1](https://github.com/Syntax-Syllogism/warden-base/releases/tag/v0.1.1) | [Catalog](evidence/README.md#0113) |

## Evidence

Each record ties a `04t` to its source commit and its code coverage result.
The [org evidence catalog](evidence/README.md) tracks subscriber-org runs by
package version. The Install evidence column links to the matching catalog entry.
The [0.1.0.1 beta record](evidence/releases/0.1.0.1/version.json) is the predecessor
in the [0.1.0.2 upgrade scenario](evidence/scenarios.md#install-upgrade).
Consumers, including the extension's pin, should use the record to check a
build before they depend on it. See [installation](installation.md) and
[contract](contract.md).

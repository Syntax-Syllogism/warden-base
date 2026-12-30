# Org evidence

Maintainers use the evidence harness to verify Warden Base package versions in
Developer scratch orgs.

Authenticate the Salesforce CLI to a Dev Hub before running. The harness
uses `DEVHUB_ALIAS` (default `devHub`) and `SCRATCH_DURATION` (default one day).
Every run needs a subscriber package version ID beginning with `04t`.

```bash
npm run org:evidence -- --scenario install-smoke --package 04tfj000000mt2DAAQ
```

The default install security type is `AdminsOnly`. Pass
`--security-type AllUsers` to measure that setting in `install-security`.
Use a separate, freshly created scratch org for each security type. Pass a
distinct `--upgrade-from <04t>` for the upgrade. The ledger lifecycle and
uninstall removal scenarios require `AdminsOnly`. The harness retains an
explicitly supplied org. It deletes orgs it creates unless you pass `--keep`.

## Scenario groups

`release.scenarioGroups` in `evidence.config.mjs` sets which scenarios share a
scratch org during a release run:

- Group 1: `install-security`, `install-smoke`, `ledger-lifecycle` and
  `uninstall-removal`, in that order, on one freshly created scratch org.
- Group 2: `install-upgrade`, on its own freshly created scratch org.

Each scenario still writes its own summary and evidence folder. The four
fresh-install scenarios accept `--org <alias>` for a disposable scratch org you
already authenticated. `install-upgrade` is marked exclusive, so it rejects
`--org` and always gets a new org.

## Latest by scenario

<!-- sf-evidence:latest:start -->

| Scenario | Coverage | Latest run | Outcome | Commit | Clean or dirty | Target |
| --- | --- | --- | --- | --- | --- | --- |
| install-security | Profile grants and object access | [Run](2026-12-11-install-security-9dfc1b1/README.md) | passed | 9dfc1b1 | clean | 0.1.5.2 |
| install-smoke | Package version, schema and CLI writes | [Run](2026-12-11-install-smoke-0423263/README.md) | passed | 0423263 | clean | 0.1.5.2 |
| install-upgrade | Upgrade, record IDs, guard and schema | [Run](2026-12-11-install-upgrade-206855e/README.md) · [Passing clean run](2026-11-23-install-upgrade-ae7f2f6/summary.md) (legacy) | blocked | 206855e | clean | 0.1.5.2 |
| ledger-lifecycle | Guard, purge and uninstall | [Run](2026-12-11-ledger-lifecycle-94d8c05/README.md) | passed | 94d8c05 | clean | 0.1.5.2 |
| uninstall-removal | Teardown prerequisites and successful uninstall | [Run](2026-12-25-uninstall-removal-37d0920-2/README.md) | passed | 37d0920 | dirty | 0.3.0.1 |

<!-- sf-evidence:latest:end -->

## Releases

<!-- sf-evidence:releases:start -->

### 0.3.0.1

Package: `04tfj000000uCzNAAU` · Commit: 4184cd2af73d78c20361d9b473187adce5173b2e · Status: released

| Scenario | Evidence |
| --- | --- |
| install-smoke | missing |
| install-upgrade | missing |
| ledger-lifecycle | missing |
| uninstall-removal | [dirty only](2026-12-25-uninstall-removal-37d0920-2/README.md) |
| install-security | missing |

### 0.2.0.1

Package: `04tfj000000suZtAAI` · Commit: f6d18c026a6d6006a84cea2e81ee716afdfd1c50 · Status: released

| Scenario | Evidence |
| --- | --- |
| install-smoke | missing |
| install-upgrade | missing |
| ledger-lifecycle | missing |
| uninstall-removal | missing |
| install-security | missing |

### 0.1.5.2

Package: `04tfj000000rPebAAE` · Commit: 3e0a53eee65cb2e1cfb3a5fed108f6353679c515 · Status: unreleased

| Scenario | Evidence |
| --- | --- |
| install-smoke | [Run](2026-12-11-install-smoke-0423263/README.md) |
| install-upgrade | [blocked only](2026-12-11-install-upgrade-206855e/README.md) |
| ledger-lifecycle | [Run](2026-12-11-ledger-lifecycle-94d8c05/README.md) |
| uninstall-removal | missing |
| install-security | [Run](2026-12-11-install-security-9dfc1b1/README.md) |

### 0.1.5.1

Package: `04tfj000000r67JAAQ` · Commit: 3a9ab0b707b145e1c61c85a55978dfb9b68a5639 · Status: unreleased

| Scenario | Evidence |
| --- | --- |
| install-smoke | [Run](2026-12-10-install-smoke-2cb87c9/README.md) |
| install-upgrade | [failed only](2026-12-10-install-upgrade-4dd0095/README.md) |
| ledger-lifecycle | [Run](2026-12-10-ledger-lifecycle-29b9a27/README.md) |
| uninstall-removal | missing |
| install-security | [Run](2026-12-10-install-security-37ffb04/README.md) |

### 0.1.4.1

Package: `04tfj000000qIyXAAU` · Commit: 6de530e420192310bf354ebb7f358abb69302196 · Status: released

| Scenario | Evidence |
| --- | --- |
| install-smoke | missing |
| install-upgrade | missing |
| ledger-lifecycle | missing |
| uninstall-removal | missing |
| install-security | missing |

### 0.1.3.1

Package: `04tfj000000qETVAA2` · Commit: 8bf8a438dbb83401e72d838c00330d4d31fd67fe · Status: unreleased

| Scenario | Evidence |
| --- | --- |
| install-smoke | missing |
| install-upgrade | missing |
| ledger-lifecycle | missing |
| uninstall-removal | missing |
| install-security | missing |

### 0.1.1.3

Package: `04tfj000000n3O9AAI` · Commit: d638260b628f381fbc9ed33cfafed4df1c65f64d · Status: promoted

| Scenario | Evidence |
| --- | --- |
| install-smoke | [dirty only](2026-11-23-install-smoke-ae7f2f6/summary.md) (legacy) |
| install-upgrade | [Run](2026-11-23-install-upgrade-ae7f2f6/summary.md) (legacy) |
| ledger-lifecycle | [Run](2026-11-23-ledger-lifecycle-ae7f2f6/summary.md) (legacy) |
| uninstall-removal | missing |
| install-security | [Run](2026-11-25-install-security-468ef66/summary.md) (legacy) |

### 0.1.1.2

Package: `04tfj000000n2S5AAI` · Commit: aa45d96973fdd5003a81265681b3c5650ad7e7c1 · Status: unreleased

| Scenario | Evidence |
| --- | --- |
| install-smoke | [dirty only](2026-11-23-install-smoke-93d0659/summary.md) (legacy) |
| install-upgrade | [Run](2026-11-23-install-upgrade-93d0659/summary.md) (legacy) |
| ledger-lifecycle | [Run](2026-11-23-ledger-lifecycle-93d0659/summary.md) (legacy) |
| uninstall-removal | missing |
| install-security | [dirty only](2026-11-23-install-security-9b388ac/summary.md) (legacy) |

### 0.1.0.2

Package: `04tfj000000mt2DAAQ` · Commit: 15d01e38b55e216c9a3dd24ce93ddc7e2a146cdb · Status: promoted

| Scenario | Evidence |
| --- | --- |
| install-smoke | missing |
| install-upgrade | missing |
| ledger-lifecycle | missing |
| uninstall-removal | missing |
| install-security | missing |

### 0.1.0.1

Package: `04tfj000000mpEjAAI` · Commit: bf9a9537bfbb5c7c70d48815c289b47cdc7d188a · Status: unreleased

| Scenario | Evidence |
| --- | --- |
| install-smoke | missing |
| install-upgrade | missing |
| ledger-lifecycle | missing |
| uninstall-removal | missing |
| install-security | missing |

<!-- sf-evidence:releases:end -->

## Findings

Build 0.1.1.3 (`04tfj000000n3O9AAI`) came from commit `d638260`. The evidence
folders carry `ae7f2f6`, the beta record commit the harness ran from. The
[upgrade run](2026-11-23-install-upgrade-ae7f2f6/summary.md) (legacy) used
0.1.0.2 as its predecessor. The
[AdminsOnly security run](2026-11-23-install-security-ae7f2f6/summary.md) (legacy)
used the same commit. The optional
[AllUsers run](2026-11-25-install-security-468ef66/summary.md) (legacy) observed
grants on 33 of 38 profiles. It carries `468ef66`, the harness fix for
licenses Salesforce skips when granting the custom permission.

Install smoke ran on the org that the upgrade kept. On that same org, the
source of a dependent extension package (commit `88dff6e`) was deployed and RunLocalTests ran
155 tests: 132 extension and 23 base. All passed once the org had the
extension's Communities settings (`enableNetworksEnabled`,
`enableOotbProfExtUserOpsEnable`). Without them, two `wdn_SiteAccessTest`
portal tests can't create their portal users. This check isn't a harness
scenario, so it has no evidence folder.

The 0.1.1.2 beta (`04tfj000000n2S5AAI`) passed the same base scenarios but
failed that extension check. Its component lock test counted queries that the
extension's component trigger adds. 0.1.1.3 fixes the test (#23). 0.1.1.2 won't
be promoted. Its passing legacy scenario runs:
[install-security](2026-11-23-install-security-9b388ac/summary.md),
[install-smoke](2026-11-23-install-smoke-93d0659/summary.md),
[install-upgrade](2026-11-23-install-upgrade-93d0659/summary.md) and
[ledger-lifecycle](2026-11-23-ledger-lifecycle-93d0659/summary.md).

## Evidence files

Each scenario writes `docs/evidence/YYYY-MM-DD-<scenario>-<short-commit>/`.
Repeated runs for the same date, scenario and commit get `-2`, `-3` and later
suffixes.

- `README.md` lists the outcome, checks and metrics. Legacy runs use `summary.md`.
- `summary.json` uses `schemaVersion: 1` for new runs and includes the results,
  source commit, target package version, security type and identities used.
- `scenario/` contains observations such as contract diffs, install or uninstall
  responses and Salesforce CLI results. Large artifacts are truncated and
  structured artifacts remain valid JSON.
- `releases/<version>/` holds the build's `version.json` record.

The harness exits with code 2 before org work if the working tree is dirty.
Untracked files under `docs/evidence/` are exempt. Use `--allow-dirty` for
local troubleshooting. Those receipts record `dirty: true` and show
`(dirty)` next to the commit in the README.

A failed or blocked scenario returns a nonzero exit code and records any
evidence collected. Harness exceptions appear as failed checks. The harness
redacts usernames, credential fields, session tokens and auth URLs from the
files. Review the files before committing them to the public evidence catalog.

## Test identities

The scratch admin installs the package, queries observations and creates the
assignment fixture. The publisher and integration actions use authenticated
non-admin users. The harness prefers Salesforce Platform seats and can use
one Salesforce seat for both CLI roles when only one seat is available. It
assigns each packaged permission set for its phase, removes it afterward and
verifies removal before the user switches roles. Removal still runs when the
phase fails. If removal also fails, the harness reports both errors. The smoke,
upgrade, ledger lifecycle, and uninstall removal summaries include the observed
license counts.

The shipped Integration permission set grants no Delete on ledger objects, so a
delete as that user fails on object permissions before the ledger guard runs.
The harness first checks that Integration grants no Delete. Then each delete
probe also holds `Warden_Evidence_Delete_Probe`, an org-only permission set the
harness creates in the evidence org. It grants Read, Edit and Delete on Run,
Item and Grant, and no Ledger Maintenance, View All or Modify All. It is never
packaged. Before `uninstall-removal` uninstalls the package, it deletes both
probe permission sets (`Warden_Evidence_Delete_Probe` and
`Warden_Evidence_Assignment_Create_Probe`) and any leftover assignments on them.
The harness checks Ledger Maintenance from the admin connection, because
anonymous Apex run by these users can't call `FeatureManagement` or `UserInfo`.

A test user must hold no Warden Base permission set before a scenario assigns
one. If an earlier run stopped mid-phase, the next run records an error for
that scenario. Remove the leftover assignment before you reuse the org with
`--org`.

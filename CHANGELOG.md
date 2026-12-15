# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0/).

## [Unreleased]

## [0.2.0] - 2026-12-15

### Added

- Promote package version 0.2.0 (`warden-base@0.2.0-1`). Subscriber package version: `04tfj000000suZtAAI` with 94% code coverage. Install link: <https://login.salesforce.com/packaging/installPackage.apexp?p0=04tfj000000suZtAAI> (use `test.salesforce.com` for a sandbox)
- Enforce unique persona business keys
- Enforce one assignment per user and persona and one component per persona, type, and reference with trigger-maintained unique keys
- Reject negative reconciliation run counts

### Changed

- **Breaking:** Persona, Assignment, Grant and Run records default to Private. Deploy `sfdx-source/unpackaged` and provision the shipped personas to share records
- **Breaking:** 0.2.0 can't upgrade an org that has 0.1.4 installed. Item Category and Action are now picklists, and Salesforce refuses the Text-to-Picklist conversion on a package upgrade. Uninstall 0.1.4 first; see [installation](docs/installation.md#upgrading-from-014)
- Restrict Component and Grant Type to the four supported access targets and retire the Persona value
- Restrict reconciliation Item Category to eight values, including Persona Assignment and Permission Set License. Action remains an unrestricted picklist

## [0.1.4] - 2026-12-07

### Added

- Migrated warden-base org evidence capture to the `sf-evidence` CLI
- Promote package version 0.1.4 (`warden-base@0.1.4-1`)
  Subscriber package version: `04tfj000000qIyXAAU` with 97% code coverage
  Install link: <https://login.salesforce.com/packaging/installPackage.apexp?p0=04tfj000000qIyXAAU> (use `test.salesforce.com` for a sandbox)

### Fixed

- Corrected the AllUsers install-security expectation and the 0.1.1.3 evidence record

## [0.1.3] - 2026-11-29

### Changed

- Internal maintenance and tooling updates

## [0.1.2] - 2026-11-23

### Security

- Resolved a high-severity advisory in the markdown-it dependency

## [0.1.1] - 2026-11-23

### Changed

- Make the base page layouts usable, with related lists, complete field sets, and a read-only ledger

### Fixed

- Require the user on assignments and grants and the type on components and grants
- Protect all editable Grant fields during revocation, including standard fields
- Align Apex metadata with API 67.0 and make trigger handlers safe when prior rows are missing
- Run the shared gate in CI, lint Node scripts, and require passing CI before building a beta
- Measure the component lock test on the lock handler alone, so subscriber triggers on components no longer fail it

## [0.1.0] - 2026-11-22

### Added

- Warden Base unlocked package holding the Warden CLI contract for Salesforce org writes, including the ledger and persona schema

### Changed

- Ledger guard now trusts administrator users

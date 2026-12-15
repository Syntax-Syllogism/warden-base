Outcome: **passed**

Started: 2026-12-11T05:09:02.523Z
Finished: 2026-12-11T05:24:20.400Z
Commit: 94d8c055f83527af3f9f8d981a442e181acde98c
Package: 0.1.5.2 (04tfj000000rPebAAE)
Security type: AdminsOnly
Org: scratch, Developer Edition

## Checks

- passed: Installed warden-base version is 04tfj000000rPebAAE — 0.1.5.2 (04tfj000000rPebAAE)
- passed: Bootstrap assigned warden_operator
- passed: Bootstrap assigned warden_viewer
- passed: Integration outside the groups can write its own Run and is denied cross-owner access
- passed: Read/Write member updates admin-owned records and cannot see the non-member Run
- passed: Read Only member sees member-owned records but cannot edit them even with Integration
- passed: Ordinary Grant edit blocked — Warden operational records can only be changed with the Ledger Maintenance permission.
- passed: Grant delete blocked — Warden operational records can only be changed with the Ledger Maintenance permission.
- passed: Run delete blocked — Warden operational records can only be changed with the Ledger Maintenance permission.
- passed: Item delete blocked — Warden operational records can only be changed with the Ledger Maintenance permission.
- passed: First two-field revocation stamp accepted
- passed: Run and Item field updates accepted
- passed: Second revocation stamp blocked — Warden operational records can only be changed with the Ledger Maintenance permission.
- passed: Clearing the revocation stamp blocked — Warden operational records can only be changed with the Ledger Maintenance permission.
- passed: Non-admin Ledger Maintenance user purged Grant and Run
- passed: Run purge cascaded to its master-detail Item
- passed: AdminsOnly System Administrator bypasses the ledger guard
- passed: Run and Item remain before uninstall
- passed: Salesforce refused uninstall and retained the package — {componentId: 0PSRL00000LmkxK, componentName: Warden Integration, referenceId: null, referenceName: null, referenceUrl: null, message: This permission set is assigned to one or more users. You can only delete permission sets that aren't assigned to users., reasonCode: 10}

## Metrics

```json
{
  "userLicenses": [
    {
      "Name": "Salesforce",
      "TotalLicenses": 2,
      "UsedLicenses": 1
    },
    {
      "Name": "Salesforce Platform",
      "TotalLicenses": 3,
      "UsedLicenses": 0
    }
  ],
  "publisherIdentity": null
}
```

Outcome: **passed**

Started: 2026-12-10T17:55:29.539Z
Finished: 2026-12-10T18:06:40.497Z
Commit: 29b9a27c6ed4a490dabcebfffa9b061fdebdc301
Package: 0.1.5.1 (04tfj000000r67JAAQ)
Security type: AdminsOnly
Org: scratch, Developer Edition

## Checks

- passed: Installed warden-base version is 04tfj000000r67JAAQ — 0.1.5.1 (04tfj000000r67JAAQ)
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
- passed: Uninstall removed the package and its populated Run object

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

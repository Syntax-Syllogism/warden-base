Outcome: **passed**

Started: 2026-12-10T17:41:34.418Z
Finished: 2026-12-10T17:48:22.047Z
Commit: 2cb87c9b6134a73ec531aa5b3ae65c0d019baaae
Package: 0.1.5.1 (04tfj000000r67JAAQ)
Security type: AdminsOnly
Org: scratch, Developer Edition

## Checks

- passed: Installed warden-base version is 04tfj000000r67JAAQ — 0.1.5.1 (04tfj000000r67JAAQ)
- passed: All four packaged permission sets exist
- passed: Ledger Maintenance custom permission exists
- passed: smoke: publisher upserted persona and inserted two components
- passed: Publisher duplicate component insert blocked
- passed: smoke: publisher denied Grant create access
- passed: smoke: integration inserted Run, Item and Grant and revoked the assignment
- passed: Integration duplicate assignment insert blocked
- passed: Integration reactivated the revoked assignment with the same ID and key
- passed: smoke: integration Run delete blocked by ledger guard — Warden operational records can only be changed with the Ledger Maintenance permission.
- passed: Subscriber schema matches contract.json — 0 differences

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
  "publisherIdentity": "base-publisher"
}
```

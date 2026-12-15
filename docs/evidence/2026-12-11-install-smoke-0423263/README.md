Outcome: **passed**

Started: 2026-12-11T04:52:09.273Z
Finished: 2026-12-11T05:01:32.403Z
Commit: 042326308125214ecb9f812d28d51ba8d95cc58c
Package: 0.1.5.2 (04tfj000000rPebAAE)
Security type: AdminsOnly
Org: scratch, Developer Edition

## Checks

- passed: Installed warden-base version is 04tfj000000rPebAAE — 0.1.5.2 (04tfj000000rPebAAE)
- passed: All four packaged permission sets exist
- passed: Ledger Maintenance custom permission exists
- passed: Bootstrap assigned warden_operator
- passed: Bootstrap assigned warden_publisher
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

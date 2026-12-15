Outcome: **failed**

Started: 2026-12-10T17:48:34.496Z
Finished: 2026-12-10T17:55:27.804Z
Commit: 4dd0095a228d2b53479ecfefd05d3ecc7cc90a2f
Package: 0.1.5.1 (04tfj000000r67JAAQ)
Security type: AdminsOnly
Org: scratch, Developer Edition

## Checks

- passed: Installed warden-base version is 04tfj000000qIyXAAU — 0.1.4.1 (04tfj000000qIyXAAU)
- passed: smoke-before: publisher upserted persona and inserted two components
- passed: smoke-before: publisher denied Grant create access
- passed: smoke-before: integration inserted Run, Item and Grant and revoked the assignment
- passed: smoke-before: integration Run delete blocked by ledger guard — Warden operational records can only be changed with the Ledger Maintenance permission.
- failed: error — run: Encountered errors installing the package! Installation errors: 
1) CustomField(wdn_Reconciliation_Item__c.wdn_Category__c) Unsupported custom field type conversion attempted., Details: wdn_Reconciliation_Item__c.wdn_Category__c: Unsupported custom field type conversion attempted.

## Metrics

```json
{
  "upgradeFrom": "04tfj000000qIyXAAU",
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

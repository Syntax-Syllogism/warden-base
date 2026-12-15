Outcome: **blocked**

Started: 2026-12-11T05:01:32.653Z
Finished: 2026-12-11T05:09:02.285Z
Commit: 206855e9739b9815293e1c74e726ec4af0e85f7c
Package: 0.1.5.2 (04tfj000000rPebAAE)
Security type: AdminsOnly
Org: scratch, Developer Edition

## Checks

- passed: Installed warden-base version is 04tfj000000qIyXAAU — 0.1.4.1 (04tfj000000qIyXAAU)
- passed: smoke-before: publisher upserted persona and inserted two components
- passed: smoke-before: publisher denied Grant create access
- passed: smoke-before: integration inserted Run, Item and Grant and revoked the assignment
- passed: smoke-before: integration Run delete blocked by ledger guard — Warden operational records can only be changed with the Ledger Maintenance permission.
- blocked: Upgrade blocked: Salesforce requires a reinstall for the field type change — Encountered errors installing the package! Installation errors: 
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

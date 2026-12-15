Outcome: **failed**

Started: 2026-12-11T05:24:20.646Z
Finished: 2026-12-11T05:27:09.749Z
Commit: d7a8a089f7602b205cf9dd127e7f3b4eab2c2666
Package: 0.1.5.2 (04tfj000000rPebAAE)
Security type: AdminsOnly
Org: scratch, Developer Edition

## Checks

- passed: Installed warden-base version is 04tfj000000rPebAAE — 0.1.5.2 (04tfj000000rPebAAE)
- failed: wdn_Persona__c internal sharing model is Private
- failed: wdn_Persona_Assignment__c internal sharing model is Private
- failed: wdn_Provisioned_Grant__c internal sharing model is Private
- failed: wdn_Reconciliation_Run__c internal sharing model is Private
- passed: wdn_ReadWrite exists with hierarchy access disabled
- passed: wdn_ReadOnly exists with hierarchy access disabled
- passed: wdn_Persona__c shares wdn_ReadWrite records with wdn_ReadWrite at Edit
- passed: wdn_Persona__c shares wdn_ReadWrite records with wdn_ReadOnly at Read
- passed: wdn_Persona_Assignment__c shares wdn_ReadWrite records with wdn_ReadWrite at Edit
- passed: wdn_Persona_Assignment__c shares wdn_ReadWrite records with wdn_ReadOnly at Read
- passed: wdn_Provisioned_Grant__c shares wdn_ReadWrite records with wdn_ReadWrite at Edit
- passed: wdn_Provisioned_Grant__c shares wdn_ReadWrite records with wdn_ReadOnly at Read
- passed: wdn_Reconciliation_Run__c shares wdn_ReadWrite records with wdn_ReadWrite at Edit
- passed: wdn_Reconciliation_Run__c shares wdn_ReadWrite records with wdn_ReadOnly at Read
- passed: Base Viewer can read all six object types with no Edit
- passed: View All is limited to Ledger Maintenance on ledger objects — []
- passed: Base permission sets grant no Modify All
- passed: Integration grants no ledger Delete
- passed: Scratch org profile inventory is available
- passed: AdminsOnly Ledger Maintenance profile grants match — {"missing":[],"unexpected":[]}

## Metrics

```json
{
  "profiles": 38,
  "profilesWithLedgerMaintenance": 1
}
```

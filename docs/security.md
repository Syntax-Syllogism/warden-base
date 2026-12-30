# Permissions and record integrity

Assign permission sets by job. Salesforce permissions are additive, so a
user who imports personas and records provisioning runs can hold both CLI
permission sets.

| Permission set           | Use                                                                                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `wdn_Integration`        | Record provision and strip activity in runs, items and grants. Read persona definitions. Update assignment status and revocation fields.                                                         |
| `wdn_Persona_Publisher`  | Upsert personas and create, edit or delete their components.                                                                                                                                     |
| `wdn_Base_Viewer`        | Read all six objects through normal record sharing. Includes access to the Warden Base app and tabs.                                                                                             |
| `wdn_Ledger_Maintenance` | Correct and purge grants, runs and items across owners. Includes View All and Modify All on those three objects and the custom permission needed to bypass the record guard. Assign temporarily. |

No shipped set can edit the business key fields. `wdn_Base_Viewer` and
`wdn_Integration` read both keys, and `wdn_Persona_Publisher` reads the
component key. The triggers set the keys. See
[persona business keys](development.md#persona-business-keys).

## Administrators and the ledger guard

Installing Warden Base with `AdminsOnly` grants the Ledger Maintenance custom
permission to the System Administrator profile. System Administrators are
trusted to bypass the ledger guard. The guard protects ledger records from
non-admin operators and integrations that lack Ledger Maintenance.

An `AllUsers` install grants `wdn_Ledger_Maintenance` to every profile whose
license can hold it: every profile except Chatter Free, Chatter External,
Force.com - Free and Work.com Only. Every such user can then bypass the
ledger guard if they have access to the operation.
Use `AdminsOnly` and assign Warden Base permission sets by job. See the
[install security evidence catalog](evidence/README.md#0113).

The guard blocks grant deletion and protects every stored Grant field, including
standard fields such as the owner, except the revocation date and revoking run.
Formula and auto-number fields are not compared. String fields are compared
case-sensitively, so a case-only edit is a protected change. A caller can set
those two fields together once. Run and item updates are
allowed so callers can fill in the audit outcome. Run and item deletion requires
Ledger Maintenance. The custom permission bypasses the guard, while Salesforce
lookup restrictions still apply.

These sets control access to Warden records. The acting Salesforce user also
needs the Salesforce permissions for any grants the CLI will manage, such as
permission-set assignments or group membership.

## Sharing model

| Object                       | Internal default     |
| ---------------------------- | -------------------- |
| `wdn_Persona__c`             | `Private`            |
| `wdn_Persona_Component__c`   | `ControlledByParent` |
| `wdn_Persona_Assignment__c`  | `Private`            |
| `wdn_Provisioned_Grant__c`   | `Private`            |
| `wdn_Reconciliation_Run__c`  | `Private`            |
| `wdn_Reconciliation_Item__c` | `ControlledByParent` |

The four standalone objects default to Private for external access. Components
and Items inherit access from their parent Persona or Run. See the
[object model](object-model.md) for relationships and integrity rules.

Each standalone object has two owner-based rules. Both use `wdn_ReadWrite` as
the source group and share its members' records as follows.

| Target group    | Record access |
| --------------- | ------------- |
| `wdn_ReadWrite` | Read/Write    |
| `wdn_ReadOnly`  | Read Only     |

Permission sets still supply object access and field-level security (FLS).
To edit another member's record through normal sharing, a user needs both
`wdn_ReadWrite` membership and Edit on the object and fields. Read-only users
need `wdn_ReadOnly` and a set such as `wdn_Base_Viewer`. The Integration set
has no Delete on Grants, Runs or Items. The ledger guard still applies.
Manage shared access through the groups and keep the defaults Private.

Only records owned by `wdn_ReadWrite` members qualify for these rules. Add
the bootstrap administrator, provisioning user, and scheduler users to
`wdn_ReadWrite` before they create Warden records. When removing a member,
transfer their records to another member to preserve access. Salesforce
administrative access such as View All Data still applies.

Ledger Maintenance grants object-level Modify All on Grants, Runs, and Items,
so a maintainer can purge records owned by other users regardless of the
owner-based sharing rules.

The package installs both groups. Deploy the rules from
`sfdx-source/unpackaged` and provision members using the shipped personas.
Second-generation packaging omits sharing rules and subscriber memberships.
See the [installation steps](installation.md).

## Broad permissions

No shipped permission set enables the system-wide `ModifyAllData`,
`ViewAllData`, `ModifyMetadata` or `CustomizeApplication` permissions. The
[metadata test](development.md#changing-metadata) fails if one does.

Object-level Modify All and View All belong on admin-type permission sets.
Ledger Maintenance is the only shipped set that grants either. A
non-admin set that grants either must say why in its `<description>`, or drop
the grant.

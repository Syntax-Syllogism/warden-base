/**
 * Maintains the unique keys for persona assignments and components.
 */
public inherited sharing class wdn_BusinessKeyHandler {
  /**
   * Populates assignment keys before inserts and updates.
   * @param rows Incoming assignments
   */
  public static void assignmentKeys(List<wdn_Persona_Assignment__c> rows) {
    Map<String, SObject> seen = new Map<String, SObject>();
    for (wdn_Persona_Assignment__c row : rows) {
      if (row.wdn_User__c == null) {
        row.wdn_User__c.addError('User is required.');
        continue;
      }
      if (row.wdn_Persona__c == null) {
        row.wdn_Persona__c.addError('Persona is required.');
        continue;
      }
      row.wdn_Assignment_Key__c =
        String.valueOf(row.wdn_User__c)
        + ':'
        + String.valueOf(row.wdn_Persona__c);
      if (!registerKey(seen, row, row.wdn_Assignment_Key__c)) {
        row.addError(
          'A persona assignment for this user and persona already exists.'
        );
      }
    }
  }

  /**
   * Populates component keys before inserts and updates.
   * @param rows Incoming components
   */
  public static void componentKeys(List<wdn_Persona_Component__c> rows) {
    Map<String, SObject> seen = new Map<String, SObject>();
    for (wdn_Persona_Component__c row : rows) {
      if (
        row.wdn_Persona__c == null
        || String.isBlank(row.wdn_Type__c)
        || String.isBlank(row.wdn_Reference__c)
      ) {
        row.addError(
          'Persona, type, and reference are required for a persona component.'
        );
        continue;
      }
      String reference = row.wdn_Reference__c.trim().toLowerCase();
      String digest =
        EncodingUtil.convertToHex(
          Crypto.generateDigest('SHA-256', Blob.valueOf(reference))
        );
      row.wdn_Component_Key__c =
        String.valueOf(row.wdn_Persona__c)
        + ':'
        + row.wdn_Type__c
        + ':'
        + digest;
      if (!registerKey(seen, row, row.wdn_Component_Key__c)) {
        row.addError(
          'A persona component for this persona, type, and reference already exists.'
        );
      }
    }
  }

  private static Boolean registerKey(
    Map<String, SObject> seen,
    SObject row,
    String key
  ) {
    String normalizedKey = key.toLowerCase();
    if (seen.containsKey(normalizedKey)) {
      return false;
    }
    seen.put(normalizedKey, row);
    return true;
  }
}

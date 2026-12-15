/**
 * Serializes changes to components that belong to the same persona.
 */
public without sharing class wdn_PersonaComponentLockHandler {
  /**
   * Maintains component keys before locking the affected personas.
   * @param rows Incoming components
   * @param oldRows Components before delete
   * @param operation The before-trigger operation
   */
  public static void beforeChange(
    List<wdn_Persona_Component__c> rows,
    List<wdn_Persona_Component__c> oldRows,
    System.TriggerOperation operation
  ) {
    if (operation == System.TriggerOperation.BEFORE_DELETE) {
      lockParents(oldRows);
      return;
    }
    wdn_BusinessKeyHandler.componentKeys(rows);
    lockParents(rows);
  }

  /**
   * Locks the parent personas for a batch of component changes.
   * @param components Incoming components, or the old records on delete
   */
  public static void lockParents(List<wdn_Persona_Component__c> components) {
    Set<Id> parents = new Set<Id>();
    for (wdn_Persona_Component__c component : components) {
      parents.add(component.wdn_Persona__c);
    }
    if (parents.isEmpty()) {
      return;
    }
    // System mode and without sharing let the batch lock every parent.
    // SOQL forbids ORDER BY on locking queries.
    Database.query(
      'SELECT Id FROM wdn_Persona__c WHERE Id IN :parents FOR UPDATE',
      AccessLevel.SYSTEM_MODE
    );
  }
}

@IsTest
private class wdn_BusinessKeyHandlerTest {
  private static User operatorWith(String permissionSetName) {
    User operator = wdn_TriggerTestUsers.minimalAccessUser('bizkey');
    insert as system operator;
    PermissionSet permission = [
      SELECT Id
      FROM PermissionSet
      WHERE Name = :permissionSetName
      WITH SYSTEM_MODE
    ];
    insert as system new PermissionSetAssignment(
      AssigneeId = operator.Id,
      PermissionSetId = permission.Id
    );
    return operator;
  }

  private static List<wdn_Persona__c> personas(Integer count) {
    List<wdn_Persona__c> rows = new List<wdn_Persona__c>();
    for (Integer i = 0; i < count; i++) {
      rows.add(
        new wdn_Persona__c(
          Name = 'Persona ' + i,
          wdn_Api_Name__c = 'persona_' + i
        )
      );
    }
    insert as system rows;
    return rows;
  }

  private static wdn_Persona_Assignment__c assignment(Id userId, Id personaId) {
    return new wdn_Persona_Assignment__c(
      wdn_User__c = userId,
      wdn_Persona__c = personaId,
      wdn_Status__c = 'Active'
    );
  }

  private static wdn_Persona_Component__c component(
    Id personaId,
    String reference
  ) {
    return new wdn_Persona_Component__c(
      wdn_Persona__c = personaId,
      wdn_Type__c = 'Permission Set',
      wdn_Reference__c = reference
    );
  }

  private static void assertDuplicate(Database.SaveResult result) {
    System.assertEquals(false, result.isSuccess());
    System.assertEquals(
      StatusCode.DUPLICATE_VALUE,
      result.getErrors()[0].getStatusCode()
    );
  }

  @IsTest
  static void assignmentsOverwriteSuppliedKeysAndRejectDuplicates() {
    User operator = operatorWith('wdn_Integration');
    System.runAs(operator) {
      List<wdn_Persona__c> parents = personas(2);
      wdn_Persona_Assignment__c first = assignment(operator.Id, parents[0].Id);
      first.wdn_Assignment_Key__c = 'caller supplied';
      Database.SaveResult[] results =
        Database.insert(
          new List<wdn_Persona_Assignment__c>{
            first,
            assignment(operator.Id, parents[0].Id)
          },
          false,
          AccessLevel.SYSTEM_MODE
        );
      System.assert(results[0].isSuccess());
      System.assertEquals(false, results[1].isSuccess());
      System.assertEquals(
        'A persona assignment for this user and persona already exists.',
        results[1].getErrors()[0].getMessage()
      );
      wdn_Persona_Assignment__c stored = [
        SELECT wdn_Assignment_Key__c
        FROM wdn_Persona_Assignment__c
        WHERE Id = :first.Id
        WITH USER_MODE
      ];
      System.assertEquals(
        String.valueOf(operator.Id) + ':' + String.valueOf(parents[0].Id),
        stored.wdn_Assignment_Key__c
      );
      System.assertEquals(37, stored.wdn_Assignment_Key__c.length());
      assertDuplicate(
        Database.insert(
          assignment(operator.Id, parents[0].Id),
          false,
          AccessLevel.SYSTEM_MODE
        )
      );

      wdn_Persona_Assignment__c other = assignment(operator.Id, parents[1].Id);
      insert as system other;
      other.wdn_Persona__c = parents[0].Id;
      assertDuplicate(Database.update(other, false, AccessLevel.SYSTEM_MODE));
    }
  }

  @IsTest
  static void reactivationKeepsTheAssignmentIdAndKey() {
    User operator = operatorWith('wdn_Integration');
    System.runAs(operator) {
      wdn_Persona_Assignment__c row =
        assignment(operator.Id, personas(1)[0].Id);
      insert as system row;
      Id assignmentId = row.Id;
      String originalKey =
        String.valueOf(operator.Id) + ':' + String.valueOf(row.wdn_Persona__c);
      update as user new wdn_Persona_Assignment__c(
        Id = assignmentId,
        wdn_Status__c = 'Revoked',
        wdn_Revoked_On__c = System.now()
      );
      update as user new wdn_Persona_Assignment__c(
        Id = assignmentId,
        wdn_Status__c = 'Active'
      );
      wdn_Persona_Assignment__c stored = [
        SELECT wdn_Assignment_Key__c, wdn_Status__c, wdn_Revoked_On__c
        FROM wdn_Persona_Assignment__c
        WHERE Id = :assignmentId
        WITH USER_MODE
      ];
      System.assertEquals(assignmentId, stored.Id);
      System.assertEquals(originalKey, stored.wdn_Assignment_Key__c);
      System.assertEquals('Active', stored.wdn_Status__c);
      System.assertEquals(null, stored.wdn_Revoked_On__c);
    }
  }

  @IsTest
  static void componentsNormalizeReferencesAndRejectCollisions() {
    User operator = operatorWith('wdn_Persona_Publisher');
    System.runAs(operator) {
      Id personaId = personas(1)[0].Id;
      wdn_Persona_Component__c first = component(personaId, ' Foo ');
      first.wdn_Component_Key__c = 'caller supplied';
      Database.SaveResult[] results =
        Database.insert(
          new List<wdn_Persona_Component__c>{
            first,
            component(personaId, 'foo')
          },
          false,
          AccessLevel.SYSTEM_MODE
        );
      System.assert(results[0].isSuccess());
      System.assertEquals(false, results[1].isSuccess());
      System.assertEquals(
        'A persona component for this persona, type, and reference already exists.',
        results[1].getErrors()[0].getMessage()
      );
      wdn_Persona_Component__c stored = [
        SELECT wdn_Component_Key__c
        FROM wdn_Persona_Component__c
        WHERE Id = :first.Id
        WITH USER_MODE
      ];
      System.assertEquals(
        String.valueOf(personaId)
        + ':Permission Set:2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae',
        stored.wdn_Component_Key__c
      );
      assertDuplicate(
        Database.insert(
          component(personaId, 'FOO'),
          false,
          AccessLevel.USER_MODE
        )
      );

      wdn_Persona_Component__c other = component(personaId, 'x'.repeat(255));
      insert as user other;
      assertDuplicate(
        Database.update(
          new wdn_Persona_Component__c(Id = other.Id, wdn_Reference__c = 'foo'),
          false,
          AccessLevel.USER_MODE
        )
      );
    }
  }

  @IsTest
  static void createsTwoHundredDistinctKeysAcrossThreePersonas() {
    User operator = operatorWith('wdn_Integration');
    List<User> users = new List<User>();
    for (Integer i = 0; i < 67; i++) {
      users.add(wdn_TriggerTestUsers.minimalAccessUser('key' + i));
    }
    insert as system users;

    System.runAs(operator) {
      List<wdn_Persona__c> parents = personas(3);
      List<wdn_Persona_Assignment__c> assignments =
        new List<wdn_Persona_Assignment__c>();
      List<wdn_Persona_Component__c> components =
        new List<wdn_Persona_Component__c>();
      for (Integer i = 0; i < 200; i++) {
        Id personaId = parents[Math.mod(i, parents.size())].Id;
        assignments.add(assignment(users[i / parents.size()].Id, personaId));
        components.add(component(personaId, 'Ref ' + (i / parents.size())));
      }
      Test.startTest();
      insert as system assignments;
      insert as system components;
      Test.stopTest();
      Set<Id> assignmentIds =
        new Map<Id, wdn_Persona_Assignment__c>(assignments).keySet();
      Set<Id> componentIds =
        new Map<Id, wdn_Persona_Component__c>(components).keySet();
      System.assertEquals(
        200,
        [
          SELECT COUNT()
          FROM wdn_Persona_Assignment__c
          WHERE Id IN :assignmentIds AND wdn_Assignment_Key__c != NULL
          WITH USER_MODE
        ]
      );
      System.assertEquals(
        200,
        [
          SELECT COUNT()
          FROM wdn_Persona_Component__c
          WHERE Id IN :componentIds AND wdn_Component_Key__c != NULL
          WITH USER_MODE
        ]
      );
    }
  }
}

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function readContract(root) {
  return JSON.parse(readFileSync(join(root, 'contract.json'), 'utf8'));
}

function fieldType(field) {
  if (field.autoNumber) return 'AutoNumber';
  const types = {
    boolean: 'Checkbox',
    datetime: 'DateTime',
    double: 'Number',
    int: 'Number',
    picklist: 'Picklist',
    string: 'Text',
    textarea: 'LongTextArea',
  };
  return types[field.type] ?? field.type;
}

export function contractCheck(ctx) {
  const { objects } = readContract(ctx.root);
  const describes = Object.fromEntries(
    Object.keys(objects).map((name) => {
      try {
        return [name, ctx.sfJson(['sobject', 'describe', '--sobject', name]).result];
      } catch (error) {
        if (error instanceof ctx.lib.SfError && /^(?:INVALID_TYPE|NOT_FOUND|NotFound)$/i.test(error.name))
          return [name, null];
        throw error;
      }
    }),
  );
  const diff = [];
  const compare = (path, expected, actual) => {
    if (JSON.stringify(expected) !== JSON.stringify(actual)) diff.push({ path, expected, actual: actual ?? null });
  };

  for (const [name, object] of Object.entries(objects)) {
    const describe = describes[name];
    if (!describe) {
      compare(name, 'Object exists', null);
      continue;
    }
    const fields = new Map(describe.fields.map((field) => [field.name, field]));
    for (const [nameOfField, expected] of Object.entries(object.fields)) {
      const path = `${name}.${nameOfField}`;
      const field = fields.get(nameOfField);
      if (!field) {
        compare(path, expected, null);
        continue;
      }
      let type = fieldType(field);
      if (field.type === 'reference') {
        const parent = describes[expected.referenceTo];
        const inverse = parent?.childRelationships.find(
          (child) => child.childSObject === name && child.field === nameOfField,
        );
        type = inverse?.cascadeDelete ? 'MasterDetail' : 'Lookup';
      }
      compare(`${path}.type`, expected.type, type);
      // A checkbox is never nillable, but Salesforce defaults it, so callers needn't send it.
      compare(`${path}.required`, expected.required, !field.nillable && field.type !== 'boolean');
      compare(`${path}.readOnly`, expected.readOnly, !field.updateable);
      compare(`${path}.unique`, Boolean(expected.unique), Boolean(field.unique));
      if (expected.externalId !== undefined) {
        compare(`${path}.externalId`, expected.externalId, Boolean(field.externalId));
      }
      if (expected.length !== undefined) compare(`${path}.length`, expected.length, field.length);
      if (expected.caseSensitive !== undefined) {
        compare(`${path}.caseSensitive`, expected.caseSensitive, Boolean(field.caseSensitive));
      }
      if (expected.restrictedPicklist !== undefined) {
        compare(`${path}.restrictedPicklist`, expected.restrictedPicklist, Boolean(field.restrictedPicklist));
      }
      if (expected.referenceTo) compare(`${path}.referenceTo`, [expected.referenceTo], field.referenceTo);
      if (expected.values) {
        const values = field.picklistValues?.filter((value) => value.active).map((value) => value.value);
        compare(`${path}.values`, [...expected.values].sort(), values?.sort());
      }
    }
    for (const [relationship, expectedChild] of Object.entries(object.childRelationships)) {
      const child = describe.childRelationships.find((entry) => entry.relationshipName === relationship);
      compare(`${name}.childRelationships.${relationship}`, expectedChild, child?.childSObject);
    }
    const expectedRules = Object.entries(object.validationRules ?? {});
    if (expectedRules.length) {
      const query = `SELECT Id, ValidationName, Active FROM ValidationRule WHERE EntityDefinition.QualifiedApiName = '${name}'`;
      const records = ctx.sfJson(['data', 'query', '--use-tooling-api', '--query', query]).result.records ?? [];
      for (const [ruleName, expectedRule] of expectedRules) {
        const rule = records.find((row) => row.ValidationName === ruleName);
        const path = `${name}.validationRules.${ruleName}`;
        const active = rule ? rule.Active === true || rule.Active === 'true' : null;
        let formula = null;
        if (rule?.Id) {
          const detailQuery = `SELECT Metadata FROM ValidationRule WHERE Id = '${rule.Id}'`;
          const detail = ctx.sfJson(['data', 'query', '--use-tooling-api', '--query', detailQuery]).result.records?.[0];
          formula = detail?.Metadata?.errorConditionFormula?.replace(/\s+/g, '') ?? null;
        }
        compare(`${path}.active`, expectedRule.active, active);
        compare(`${path}.errorConditionFormula`, expectedRule.errorConditionFormula, formula);
      }
    }
  }
  const validationDiffs = diff.filter((entry) => entry.path.includes('.validationRules.'));
  ctx.artifact('scenario/contract-diff.json', diff);
  ctx.check(
    'Subscriber validation rules match contract.json',
    validationDiffs.length === 0,
    `${validationDiffs.length} differences`,
  );
  ctx.check('Subscriber schema matches contract.json', diff.length === 0, `${diff.length} differences`);
  return diff.length === 0;
}

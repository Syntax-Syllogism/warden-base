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
  }
  ctx.artifact('scenario/contract-diff.json', diff);
  ctx.check('Subscriber schema matches contract.json', diff.length === 0, `${diff.length} differences`);
  return diff.length === 0;
}

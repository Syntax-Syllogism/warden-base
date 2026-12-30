#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseStringPromise } from 'xml2js';

const root = fileURLToPath(new URL('../', import.meta.url));
export const metadataRoot = join(root, 'sfdx-source/base/main');
export const objectRoot = join(metadataRoot, 'schema/customObjects/objects');
export const permissionRoot = join(metadataRoot, 'user/permissionsets');

export async function readMetadata(path, rootElement) {
  const document = await parseStringPromise(readFileSync(path, 'utf8'), { trim: true });
  if (!document[rootElement]) throw new Error(`Expected <${rootElement}> in ${path}`);
  return document[rootElement];
}

export function promotedVersions(releasesMarkdown) {
  return Array.from(
    releasesMarkdown.matchAll(/^\|\s*(\d+\.\d+\.\d+)\s*\(build\s+\d+\.\d+\.\d+\.\d+\)\s*\|/gm),
    ([, version]) => version,
  );
}

export function assertUnpromotedVersion(version, releasesMarkdown) {
  if (promotedVersions(releasesMarkdown).includes(version)) {
    throw new Error(
      `Package version ${version} is already promoted in docs/releases.md. Raise versionNumber in sfdx-project.json.`,
    );
  }
}

export async function generateContract() {
  const project = JSON.parse(readFileSync(join(root, 'sfdx-project.json'), 'utf8'));
  const { package: packageName, versionNumber } = project.packageDirectories.find((dir) => dir.default);
  const objectNames = readdirSync(objectRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  const objects = Object.fromEntries(objectNames.map((name) => [name, { fields: {}, childRelationships: {} }]));
  const uniqueExternalIds = new Set();

  for (const name of objectNames) {
    const directory = join(objectRoot, name);
    const object = await readMetadata(join(directory, name + '.object-meta.xml'), 'CustomObject');
    const fieldDirectory = join(directory, 'fields');
    const fields = objects[name].fields;
    if (object.nameField) {
      const type = object.nameField[0].type[0];
      // Salesforce fills a blank text Name with the record ID, so the API doesn't require one.
      fields.Name = { type, required: type === 'AutoNumber', readOnly: type === 'AutoNumber' };
    }

    for (const file of readdirSync(fieldDirectory).sort()) {
      if (!file.endsWith('.field-meta.xml')) continue;
      const metadata = await readMetadata(join(fieldDirectory, file), 'CustomField');
      const [field] = metadata.fullName;
      const [type] = metadata.type;
      const referenceTo = metadata.referenceTo?.[0];
      const relationshipName = metadata.relationshipName?.[0];
      const valueSet = metadata.valueSet?.[0];
      const values = valueSet?.valueSetDefinition?.[0].value;
      fields[field] = {
        type,
        required: metadata.required?.[0] === 'true' || type === 'MasterDetail',
        // A parent that can't be reassigned is set on insert and can't be updated.
        readOnly: type === 'MasterDetail' && metadata.reparentableMasterDetail?.[0] !== 'true',
      };
      if (metadata.length?.[0] !== undefined) fields[field].length = Number(metadata.length[0]);
      if (metadata.unique?.[0] === 'true') fields[field].unique = true;
      if (metadata.externalId?.[0] === 'true') fields[field].externalId = true;
      if (metadata.unique?.[0] === 'true' && metadata.externalId?.[0] === 'true') {
        uniqueExternalIds.add(`${name}.${field}`);
      }
      if (metadata.caseSensitive?.[0] === 'false') fields[field].caseSensitive = false;
      if (type === 'Picklist') fields[field].restrictedPicklist = valueSet?.restricted?.[0] === 'true';
      if (referenceTo) fields[field].referenceTo = referenceTo;
      if (relationshipName) fields[field].relationshipName = relationshipName;
      if (values) fields[field].values = values.map((value) => value.fullName[0]);

      if (relationshipName && Object.hasOwn(objects, referenceTo)) {
        const relationships = objects[referenceTo].childRelationships;
        const childName = relationshipName + '__r';
        if (Object.hasOwn(relationships, childName)) {
          throw new Error(`Duplicate child relationship ${referenceTo}.${childName}`);
        }
        relationships[childName] = name;
      }
    }

    const validationDirectory = join(directory, 'validationRules');
    if (existsSync(validationDirectory)) {
      const validationRules = {};
      for (const file of readdirSync(validationDirectory).sort()) {
        if (!file.endsWith('.validationRule-meta.xml')) continue;
        const rule = await readMetadata(join(validationDirectory, file), 'ValidationRule');
        const [ruleName] = rule.fullName;
        const errorConditionFormula = rule.errorConditionFormula[0].replace(/\s+/g, '');
        validationRules[ruleName] = {
          active: rule.active[0] === 'true',
          fields: [...new Set(errorConditionFormula.match(/\bwdn_[A-Za-z0-9_]+__c\b/g) ?? [])],
          errorConditionFormula,
        };
      }
      if (Object.keys(validationRules).length) objects[name].validationRules = validationRules;
    }
  }

  const permissionSets = {};
  const fieldAccess = new Map();
  for (const file of readdirSync(permissionRoot).sort()) {
    if (!file.endsWith('.permissionset-meta.xml')) continue;
    const metadata = await readMetadata(join(permissionRoot, file), 'PermissionSet');
    for (const permission of metadata.fieldPermissions ?? []) {
      const [field] = permission.field;
      if (!uniqueExternalIds.has(field)) continue;
      if (permission.editable?.[0] === 'true') fieldAccess.set(field, 'editable');
      else if (permission.readable?.[0] === 'true' && !fieldAccess.has(field)) fieldAccess.set(field, 'readOnly');
    }
    const access = {};
    for (const permission of metadata.objectPermissions ?? []) {
      access[permission.object[0]] = [...'CRED']
        .filter(
          (letter, index) =>
            permission[['allowCreate', 'allowRead', 'allowEdit', 'allowDelete'][index]]?.[0] === 'true',
        )
        .join('');
    }
    permissionSets[file.replace('.permissionset-meta.xml', '')] = access;
  }

  for (const [fieldPath, access] of fieldAccess) {
    if (access === 'readOnly') {
      const [object, field] = fieldPath.split('.');
      objects[object].fields[field].readOnlyByPermissionSet = true;
    }
  }

  return { package: packageName, version: versionNumber.split('.').slice(0, 3).join('.'), objects, permissionSets };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const path = join(root, 'contract.json');
  const generated = JSON.stringify(await generateContract(), null, 2) + '\n';
  if (process.argv.includes('--check')) {
    try {
      assertUnpromotedVersion(generated.version, readFileSync(join(root, 'docs/releases.md'), 'utf8'));
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
    if (readFileSync(path, 'utf8').replaceAll('\r\n', '\n') !== generated) {
      console.error('contract.json is out of date. Run npm run contract:generate and commit the result.');
      process.exitCode = 1;
    }
  } else {
    writeFileSync(path, generated);
  }
}

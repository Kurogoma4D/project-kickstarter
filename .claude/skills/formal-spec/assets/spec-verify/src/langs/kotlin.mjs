import { decl, childrenOfType, firstOfType, descendantsOfType } from './common.mjs';

function supertypesOf(node) {
  return childrenOfType(node, 'delegation_specifier').map((d) => {
    const ut = descendantsOfType(d, 'type_identifier')[0];
    return ut?.text;
  }).filter(Boolean);
}

function isSealed(node) {
  const mods = firstOfType(node, 'modifiers');
  return !!mods && descendantsOfType(mods, 'class_modifier').some((m) => m.text === 'sealed');
}

function describeClass(node, parent) {
  const name = firstOfType(node, 'type_identifier', 'simple_identifier')?.text;
  const enumBody = firstOfType(node, 'enum_class_body');
  if (enumBody) {
    const members = childrenOfType(enumBody, 'enum_entry').map((e) => firstOfType(e, 'simple_identifier')?.text).filter(Boolean);
    return [decl('enum', name, node, { members, parent })];
  }
  const fields = [];
  const ctor = firstOfType(node, 'primary_constructor');
  for (const p of childrenOfType(ctor, 'class_parameter')) {
    const n = firstOfType(p, 'simple_identifier');
    if (n) fields.push(n.text);
  }
  const body = firstOfType(node, 'class_body');
  for (const prop of childrenOfType(body, 'property_declaration')) {
    const v = firstOfType(prop, 'variable_declaration');
    const n = firstOfType(v, 'simple_identifier');
    if (n) fields.push(n.text);
  }
  const out = [decl('record', name, node, { fields, sealed: isSealed(node), supertypes: supertypesOf(node), parent })];
  for (const nested of childrenOfType(body, 'class_declaration', 'object_declaration')) {
    out.push(...describeNode(nested, name));
  }
  return out;
}

function describeNode(node, parent = null) {
  switch (node.type) {
    case 'class_declaration':
      return describeClass(node, parent);
    case 'object_declaration': {
      const name = firstOfType(node, 'type_identifier')?.text;
      return [decl('record', name, node, { supertypes: supertypesOf(node), parent })];
    }
    case 'function_declaration':
      return [decl('function', firstOfType(node, 'simple_identifier')?.text, node, { parent })];
    default:
      return [];
  }
}

export function describe(node) {
  return describeNode(node);
}

export const topLevelContainers = ['source_file'];

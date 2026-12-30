import { decl, childrenOfType, descendantsOfType } from './common.mjs';

function classFields(body) {
  const out = [];
  for (const d of childrenOfType(body, 'declaration')) {
    if (d.namedChildren.some((c) => /constructor_signature|function_signature|getter_signature|setter_signature/.test(c.type))) continue;
    for (const id of descendantsOfType(d, 'initialized_identifier')) {
      const n = id.namedChildren.find((c) => c.type === 'identifier');
      if (n) out.push(n.text);
    }
    for (const id of childrenOfType(d, 'static_final_declaration_list', 'identifier_list')) {
      for (const n of descendantsOfType(id, 'identifier')) out.push(n.text);
    }
  }
  return out;
}

export function describe(node) {
  const name = node.childForFieldName('name')?.text;
  switch (node.type) {
    case 'enum_declaration': {
      const body = node.childForFieldName('body');
      const members = childrenOfType(body, 'enum_constant').map((c) => c.childForFieldName('name')?.text ?? c.text);
      return [decl('enum', name, node, { members })];
    }
    case 'class_definition': {
      const sealed = node.namedChildren.some((c) => c.type === 'sealed' || c.text === 'sealed');
      const sup = node.childForFieldName('superclass');
      const supertypes = sup ? descendantsOfType(sup, 'type_identifier').map((t) => t.text) : [];
      const interfaces = node.namedChildren.find((c) => c.type === 'interfaces');
      if (interfaces) supertypes.push(...descendantsOfType(interfaces, 'type_identifier').map((t) => t.text));
      return [decl('record', name, node, { fields: classFields(node.childForFieldName('body')), sealed, supertypes })];
    }
    case 'function_signature':
      return [decl('function', name, node)];
    default:
      return [];
  }
}

export const topLevelContainers = ['program'];

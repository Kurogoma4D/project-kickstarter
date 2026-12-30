import { decl, childrenOfType, firstOfType, descendantsOfType } from './common.mjs';

function names(node, field) {
  return node.childrenForFieldName(field).filter(Boolean).map((n) => n.text);
}

export function describe(node) {
  switch (node.type) {
    case 'class_declaration': {
      const name = node.childForFieldName('name')?.text;
      const body = node.childForFieldName('body');
      const inheritance = childrenOfType(node, 'inheritance_specifier').map((s) => s.text);
      if (body?.type === 'enum_class_body') {
        const variants = [];
        for (const entry of childrenOfType(body, 'enum_entry')) {
          const entryNames = names(entry, 'name');
          const data = entry.childForFieldName('data_contents');
          const fields = data ? childrenOfType(data, 'simple_identifier').map((n) => n.text) : [];
          for (const n of entryNames) variants.push({ name: n, fields: entryNames.length === 1 ? fields : [] });
        }
        const isUnion = variants.some((v) => v.fields.length > 0);
        return [isUnion
          ? decl('union', name, node, { variants, supertypes: inheritance })
          : decl('enum', name, node, { members: variants.map((v) => v.name), supertypes: inheritance })];
      }
      const fields = childrenOfType(body, 'property_declaration').flatMap((p) =>
        descendantsOfType(p, 'pattern').map((pt) => pt.childForFieldName('bound_identifier')?.text).filter(Boolean));
      return [decl('record', name, node, { fields, supertypes: inheritance })];
    }
    case 'function_declaration':
      return [decl('function', node.childForFieldName('name')?.text, node)];
    default:
      return [];
  }
}

export const topLevelContainers = ['source_file'];
export { firstOfType };

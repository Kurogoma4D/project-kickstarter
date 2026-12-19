import { decl, childrenOfType, firstOfType } from './common.mjs';

const DISCRIMINANTS = ['kind', 'type', 'tag'];

function unwrap(node) {
  if (node.type === 'export_statement') return node.childForFieldName('declaration') ?? node;
  return node;
}

function propName(sig) {
  return sig.childForFieldName('name')?.text ?? null;
}

function literalOf(sig) {
  const t = sig.childForFieldName('type');
  const lit = t?.namedChildren.find((c) => c.type === 'literal_type');
  const s = lit?.namedChildren.find((c) => c.type === 'string');
  return s ? s.text.slice(1, -1) : null;
}

function objectFields(obj) {
  return childrenOfType(obj, 'property_signature', 'public_field_definition').map(propName).filter(Boolean);
}

function describeAlias(node, name) {
  const value = node.childForFieldName('value');
  if (!value) return decl('other', name, node);
  if (value.type === 'object_type') return decl('record', name, node, { fields: objectFields(value) });
  if (value.type === 'union_type') {
    const parts = [];
    const flatten = (n) => (n.type === 'union_type' ? n.namedChildren.forEach(flatten) : parts.push(n));
    flatten(value);
    if (parts.every((p) => p.type === 'literal_type')) {
      return decl('enum', name, node, { members: parts.map((p) => p.text.replace(/^['"]|['"]$/g, '')) });
    }
    if (parts.every((p) => p.type === 'object_type')) {
      const variants = [];
      for (const obj of parts) {
        const sigs = childrenOfType(obj, 'property_signature');
        const disc = sigs.find((s) => DISCRIMINANTS.includes(propName(s)) && literalOf(s));
        if (!disc) return decl('other', name, node);
        variants.push({
          name: literalOf(disc),
          fields: sigs.filter((s) => s !== disc).map(propName).filter(Boolean),
        });
      }
      return decl('union', name, node, { variants });
    }
  }
  return decl('other', name, node);
}

export function describe(raw) {
  const node = unwrap(raw);
  const name = node.childForFieldName('name')?.text;
  switch (node.type) {
    case 'enum_declaration': {
      const body = node.childForFieldName('body');
      const members = body
        ? body.namedChildren
            .map((m) => (m.type === 'enum_assignment' ? m.childForFieldName('name')?.text : m.type === 'property_identifier' ? m.text : null))
            .filter(Boolean)
        : [];
      return [decl('enum', name, node, { members })];
    }
    case 'interface_declaration':
      return [decl('record', name, node, { fields: objectFields(node.childForFieldName('body')) })];
    case 'type_alias_declaration':
      return [describeAlias(node, name)];
    case 'class_declaration': {
      const body = node.childForFieldName('body');
      return [decl('record', name, node, { fields: objectFields(body) })];
    }
    case 'function_declaration':
      return [decl('function', name, node)];
    case 'lexical_declaration': {
      const d = firstOfType(node, 'variable_declarator');
      const v = d?.childForFieldName('value');
      const kind = v && /function|arrow_function/.test(v.type) ? 'function' : 'other';
      return d ? [decl(kind, d.childForFieldName('name')?.text, node)] : [];
    }
    default:
      return [];
  }
}

export const topLevelContainers = ['program'];

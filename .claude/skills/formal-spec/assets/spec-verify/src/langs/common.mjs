export const SPEC_TAG = /@spec\s+([A-Z]+-\d+(?:\s*,\s*[A-Z]+-\d+)*)/;

export function norm(name) {
  return String(name).toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function childrenOfType(node, ...types) {
  return node ? node.namedChildren.filter((c) => types.includes(c.type)) : [];
}

export function firstOfType(node, ...types) {
  return node ? node.namedChildren.find((c) => types.includes(c.type)) ?? null : null;
}

export function descendantsOfType(node, type) {
  return node ? node.descendantsOfType(type) : [];
}

export function isComment(node) {
  return /comment/.test(node.type);
}

export function decl(kind, name, node, extra = {}) {
  return {
    kind,
    name,
    line: node.startPosition.row + 1,
    fields: [],
    members: [],
    variants: [],
    supertypes: [],
    sealed: false,
    parent: null,
    ...extra,
  };
}

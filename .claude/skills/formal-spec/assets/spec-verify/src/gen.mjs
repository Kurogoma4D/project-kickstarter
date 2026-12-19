/** Deterministic pseudo-random numbers (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
  };
}

function shortName(full) {
  return full.split('.').pop();
}

/**
 * Generates random JSON values for Lean types exported by `speckit symbols`, in the encoding
 * that Lean's derived `FromJson` accepts: structures are objects, constructors without
 * fields are strings, constructors with fields are `{"ctor": {field: value}}`.
 */
export class Generator {
  constructor(types, overrides = {}, seed = 1) {
    this.types = new Map(types.map((t) => [t.name, t]));
    this.overrides = overrides;
    this.r = rng(seed);
  }

  number(o, signed) {
    if (o.values) return this.r.pick(o.values);
    const min = o.min ?? (signed ? -100000 : 0);
    const max = o.max ?? 100000;
    const roll = this.r.next();
    const edges = [min, max, Math.max(min, Math.min(max, 0)), Math.max(min, Math.min(max, 1))];
    if (roll < 0.15) return this.r.pick(edges);
    if (roll < 0.65) return this.r.int(Math.max(min, Math.min(max, signed ? -100 : 0)), Math.min(max, Math.max(min, 100)));
    return this.r.int(min, max);
  }

  value(desc, path, depth = 0) {
    const o = this.overrides[path] ?? {};
    if (o.values && typeof desc !== 'object') return this.r.pick(o.values);
    if (desc === 'nat') return this.number(o, false);
    if (desc === 'int') return this.number(o, true);
    if (desc === 'bool') return this.r.next() < 0.5;
    if (desc === 'string') {
      const len = this.r.int(0, o.maxLength ?? 8);
      let s = '';
      for (let i = 0; i < len; i++) s += this.r.pick('abcxyzあい 0_-'.split(''));
      return s;
    }
    if (desc.list) {
      const len = depth > 3 ? 0 : this.r.int(o.minLength ?? 0, o.maxLength ?? 4);
      return Array.from({ length: len }, () => this.value(desc.list, path, depth + 1));
    }
    if (desc.option) return this.r.next() < 0.3 ? null : this.value(desc.option, path, depth + 1);
    if (desc.ref) return this.ofType(desc.ref, depth + 1);
    throw new Error(`cannot generate values for ${JSON.stringify(desc)} at ${path}`);
  }

  ofType(name, depth = 0) {
    const t = this.types.get(name);
    if (!t) throw new Error(`unknown type ${name}`);
    const s = shortName(name);
    if (t.kind === 'alias') return this.value(t.type, s, depth);
    if (t.kind === 'structure') {
      const obj = {};
      for (const f of t.fields) obj[f.name] = this.value(f.type, `${s}.${f.name}`, depth);
      return obj;
    }
    const allowed = this.overrides[s]?.ctors;
    const ctors = allowed ? t.ctors.filter((c) => allowed.includes(c.name)) : t.ctors;
    const c = this.r.pick(ctors);
    if (c.fields.length === 0) return c.name;
    const args = {};
    for (const f of c.fields) args[f.name] = this.value(f.type, `${s}.${c.name}.${f.name}`, depth);
    return { [c.name]: args };
  }
}

export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return a === b;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  const ka = Object.keys(a).filter((k) => a[k] !== null && a[k] !== undefined);
  const kb = Object.keys(b).filter((k) => b[k] !== null && b[k] !== undefined);
  return ka.length === kb.length && ka.every((k) => deepEqual(a[k], b[k]));
}

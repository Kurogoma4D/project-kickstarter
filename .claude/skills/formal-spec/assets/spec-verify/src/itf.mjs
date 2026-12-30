/**
 * Converts ITF values (Quint's trace format) to plain JSON: integers become numbers, sets
 * become sorted arrays, maps with string keys become objects, variants without a payload
 * become their tag and variants with a payload become `{"Tag": payload}`.
 */
export function fromItf(v) {
  if (Array.isArray(v)) return v.map(fromItf);
  if (v === null || typeof v !== 'object') return v;
  if ('#bigint' in v) return Number(v['#bigint']);
  if ('#set' in v) return v['#set'].map(fromItf).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  if ('#tup' in v) return v['#tup'].length === 0 ? null : v['#tup'].map(fromItf);
  if ('#map' in v) {
    const pairs = v['#map'].map(([k, val]) => [fromItf(k), fromItf(val)]);
    if (pairs.every(([k]) => typeof k === 'string')) return Object.fromEntries(pairs);
    return pairs;
  }
  if ('tag' in v && 'value' in v && Object.keys(v).length === 2) {
    const payload = fromItf(v.value);
    return payload === null ? v.tag : { [v.tag]: payload };
  }
  const out = {};
  for (const [k, val] of Object.entries(v)) {
    if (k.startsWith('#') || k.startsWith('mbt::')) continue;
    out[k] = fromItf(val);
  }
  return out;
}

/** The action taken and its nondeterministic picks for one ITF state produced with `--mbt`. */
export function stepOf(state) {
  const picks = {};
  for (const [k, v] of Object.entries(state['mbt::nondetPicks'] ?? {})) {
    if (v && v.tag === 'Some') picks[k] = fromItf(v.value);
  }
  return { action: state['mbt::actionTaken'], args: picks };
}

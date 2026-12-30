import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import { expandGlobs } from './glob.mjs';
import { parseFile, makeQuery, getLanguage } from './parser.mjs';
import { SPEC_TAG, isComment, norm } from './langs/common.mjs';
import { levelNum } from './config.mjs';
import * as typescript from './langs/typescript.mjs';
import * as dart from './langs/dart.mjs';
import * as swift from './langs/swift.mjs';
import * as kotlin from './langs/kotlin.mjs';

const LANGS = { typescript, tsx: typescript, dart, swift, kotlin };

function tagIds(text) {
  const m = SPEC_TAG.exec(text);
  return m ? m[1].split(',').map((s) => s.trim()) : [];
}

/**
 * The declaration a tag comment documents: the next non-comment sibling. Some grammars fold
 * a trailing comment into the preceding node (Kotlin's package header), so when the comment
 * is the last child, the search continues after its parent.
 */
function nextDeclaration(node) {
  let cur = node;
  while (cur) {
    let n = cur.nextNamedSibling;
    while (n && isComment(n)) n = n.nextNamedSibling;
    if (n) return n;
    cur = cur.parent;
  }
  return null;
}

/** Collects declarations and `@spec` tags from one file. */
async function scanFile(root, language, rel) {
  const mod = LANGS[language];
  const { tree } = await parseFile(language, path.join(root, rel));
  const decls = [];
  const tags = [];
  const tagged = new Map();

  for (const c of tree.rootNode.descendantsOfType(['comment', 'line_comment', 'multiline_comment', 'block_comment', 'documentation_comment'])) {
    const ids = tagIds(c.text);
    if (ids.length === 0) continue;
    const target = nextDeclaration(c);
    for (const id of ids) tags.push({ id, file: rel, line: c.startPosition.row + 1 });
    if (target) {
      const key = target.id;
      tagged.set(key, [...(tagged.get(key) ?? []), ...ids]);
    }
  }

  const visit = (node) => {
    for (const child of node.namedChildren) {
      if (isComment(child)) continue;
      const described = mod.describe(child);
      if (described.length > 0) {
        const ids = tagged.get(child.id) ?? [];
        described.forEach((d, i) => {
          d.file = rel;
          d.tags = i === 0 ? ids : [];
          decls.push(d);
        });
      }
    }
  };
  visit(tree.rootNode);
  return { decls, tags };
}

/** Builds union declarations from sealed hierarchies (Dart, Kotlin). */
function assembleUnions(decls) {
  for (const parent of decls.filter((d) => d.sealed)) {
    const children = decls.filter((d) => d !== parent && d.supertypes.includes(parent.name));
    parent.kind = 'union';
    parent.variants = children.map((c) => ({ name: c.name, fields: c.fields }));
  }
}

function variantKey(parentName, variantName) {
  let v = norm(variantName);
  const p = norm(parentName);
  if (v !== p && v.startsWith(p)) v = v.slice(p.length);
  else if (v !== p && v.endsWith(p)) v = v.slice(0, -p.length);
  return v;
}

function diffSets(expected, actual) {
  const e = new Map(expected.map((x) => [norm(x), x]));
  const a = new Map(actual.map((x) => [norm(x), x]));
  return {
    missing: [...e.keys()].filter((k) => !a.has(k)).map((k) => e.get(k)),
    extra: [...a.keys()].filter((k) => !e.has(k)).map((k) => a.get(k)),
  };
}

/** Compares one Lean type with one implementation declaration. */
function compareType(leanType, impl) {
  const problems = [];
  if (leanType.kind === 'structure') {
    if (impl.kind !== 'record') return [`${impl.name} は ${leanType.name} に対応するレコード型であるべきですが ${impl.kind} です`];
    const d = diffSets(leanType.fields.map((f) => f.name), impl.fields);
    if (d.missing.length) problems.push(`${impl.name} にフィールド ${d.missing.join(', ')} がありません`);
    if (d.extra.length) problems.push(`${impl.name} に仕様にないフィールド ${d.extra.join(', ')} があります`);
  } else if (leanType.kind === 'inductive') {
    const isEnum = leanType.ctors.every((c) => c.fields.length === 0);
    if (isEnum && impl.kind === 'enum') {
      const d = diffSets(leanType.ctors.map((c) => c.name), impl.members);
      if (d.missing.length) problems.push(`${impl.name} に列挙子 ${d.missing.join(', ')} がありません`);
      if (d.extra.length) problems.push(`${impl.name} に仕様にない列挙子 ${d.extra.join(', ')} があります`);
    } else if (impl.kind === 'union' || (isEnum && impl.kind === 'enum')) {
      const implVariants = new Map(impl.variants.map((v) => [variantKey(impl.name, v.name), v]));
      for (const c of leanType.ctors) {
        const v = implVariants.get(norm(c.name));
        if (!v) {
          problems.push(`${impl.name} にバリアント ${c.name} がありません`);
          continue;
        }
        const d = diffSets(c.fields.map((f) => f.name), v.fields);
        if (d.missing.length) problems.push(`${impl.name}.${v.name} にフィールド ${d.missing.join(', ')} がありません`);
        if (d.extra.length) problems.push(`${impl.name}.${v.name} に仕様にないフィールド ${d.extra.join(', ')} があります`);
        implVariants.delete(norm(c.name));
      }
      for (const v of implVariants.values()) problems.push(`${impl.name} に仕様にないバリアント ${v.name} があります`);
    } else {
      problems.push(`${impl.name} は ${leanType.name} に対応する列挙型か直和型であるべきですが ${impl.kind} です`);
    }
  }
  return problems;
}

async function runRules(cfg, scanned) {
  const results = [];
  if (!fs.existsSync(cfg.rulesDir)) return results;
  const files = fs.readdirSync(cfg.rulesDir).filter((f) => /\.ya?ml$/.test(f)).sort();
  for (const f of files) {
    const docs = YAML.parseAllDocuments(fs.readFileSync(path.join(cfg.rulesDir, f), 'utf8')).map((d) => d.toJSON());
    for (const rule of docs.flat().filter(Boolean)) {
      const mode = rule.mode ?? 'forbid';
      for (const target of cfg.targets.filter((t) => t.language === rule.language)) {
        const candidates = rule.files ? expandGlobs(cfg.root, rule.files) : scanned[target.name].sources;
        const query = await makeQuery(rule.language, rule.query);
        const hits = [];
        for (const rel of candidates) {
          const { tree } = await parseFile(rule.language, path.join(cfg.root, rel));
          for (const m of query.matches(tree.rootNode)) {
            const cap = m.captures.find((c) => c.name === 'hit') ?? m.captures[0];
            if (cap) hits.push({ file: rel, line: cap.node.startPosition.row + 1, text: cap.node.text.slice(0, 120) });
          }
        }
        const violated = mode === 'require' ? hits.length === 0 : hits.length > 0;
        results.push({
          id: rule.id, spec: rule.spec ?? null, target: target.name, mode,
          message: rule.message ?? '', ok: !violated, hits: mode === 'forbid' ? hits : [],
        });
      }
    }
  }
  return results;
}

export async function runAst(cfg) {
  const started = Date.now();
  const scanned = {};
  // Loading a grammar after other grammars have parsed files is much slower in
  // web-tree-sitter, so every grammar is loaded before the first parse.
  for (const lang of new Set(cfg.targets.map((t) => t.language))) await getLanguage(lang);
  for (const t of cfg.targets) {
    const sources = expandGlobs(cfg.root, t.sources);
    const tests = expandGlobs(cfg.root, t.tests);
    const decls = [];
    const implTags = [];
    const testTags = [];
    for (const rel of sources) {
      const r = await scanFile(cfg.root, t.language, rel);
      decls.push(...r.decls);
      implTags.push(...r.tags);
    }
    for (const rel of tests) {
      const r = await scanFile(cfg.root, t.language, rel);
      testTags.push(...r.tags);
    }
    assembleUnions(decls);
    scanned[t.name] = { sources, tests, decls, implTags, testTags };
  }

  const known = new Set(cfg.specMap.map((r) => r.id));
  const trace = [];
  const unknownTags = [];
  for (const t of cfg.targets) {
    const s = scanned[t.name];
    for (const tag of [...s.implTags, ...s.testTags]) {
      if (!known.has(tag.id)) unknownTags.push({ target: t.name, ...tag });
    }
    for (const req of cfg.specMap) {
      if (levelNum(req.level) < 1) continue;
      const impl = s.implTags.filter((x) => x.id === req.id);
      const tests = s.testTags.filter((x) => x.id === req.id);
      trace.push({
        id: req.id, target: t.name, impl: impl.map((x) => `${x.file}:${x.line}`),
        tests: tests.map((x) => `${x.file}:${x.line}`), ok: impl.length > 0 && tests.length > 0,
      });
    }
  }

  const symbolsPath = path.join(cfg.outDir, 'symbols.json');
  const symbols = fs.existsSync(symbolsPath) ? JSON.parse(fs.readFileSync(symbolsPath, 'utf8')) : null;
  const typeChecks = [];
  for (const req of cfg.specMap) {
    if (!req.lean || Object.keys(req.types).length === 0) continue;
    for (const [leanShort, implName] of Object.entries(req.types)) {
      const leanName = `${req.lean.namespace}.${leanShort}`;
      const leanType = symbols?.types.find((x) => x.name === leanName);
      for (const t of cfg.targets) {
        const entry = { id: req.id, target: t.name, lean: leanName, impl: implName, problems: [] };
        if (!symbols) entry.problems.push('Lean のシンボルがありません。先に formal を実行してください');
        else if (!leanType) entry.problems.push(`Lean に型 ${leanName} がありません`);
        const impl = scanned[t.name].decls.find((d) => d.name === implName);
        if (!impl) entry.problems.push(`実装に型 ${implName} がありません`);
        else if (!impl.tags.includes(req.id)) entry.problems.push(`${implName} に @spec ${req.id} が付いていません (${impl.file}:${impl.line})`);
        if (leanType && impl) entry.problems.push(...compareType(leanType, impl));
        entry.ok = entry.problems.length === 0;
        typeChecks.push(entry);
      }
    }
  }

  const rules = await runRules(cfg, scanned);
  const ok = trace.every((x) => x.ok) && unknownTags.length === 0 && typeChecks.every((x) => x.ok) && rules.every((x) => x.ok);
  return { ok, trace, unknownTags, typeChecks, rules, seconds: (Date.now() - started) / 1000 };
}

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { Parser, Language, Query } from 'web-tree-sitter';

const require = createRequire(import.meta.url);
const GRAMMARS = {
  typescript: 'tree-sitter-typescript.wasm',
  tsx: 'tree-sitter-tsx.wasm',
  dart: 'tree-sitter-dart.wasm',
  swift: 'tree-sitter-swift.wasm',
  kotlin: 'tree-sitter-kotlin.wasm',
};

let initialized = false;
const languages = new Map();

export async function getLanguage(name) {
  if (!GRAMMARS[name]) throw new Error(`unsupported language: ${name}`);
  if (!initialized) {
    await Parser.init();
    initialized = true;
  }
  if (!languages.has(name)) {
    const dir = path.join(path.dirname(require.resolve('tree-sitter-wasms/package.json')), 'out');
    languages.set(name, await Language.load(path.join(dir, GRAMMARS[name])));
  }
  return languages.get(name);
}

const parsed = new Map();

export async function parseFile(language, file) {
  const key = `${language}:${file}`;
  if (parsed.has(key)) return parsed.get(key);
  const lang = await getLanguage(language);
  const parser = new Parser();
  parser.setLanguage(lang);
  const source = fs.readFileSync(file, 'utf8');
  const result = { tree: parser.parse(source), source };
  parsed.set(key, result);
  return result;
}

export async function makeQuery(language, source) {
  return new Query(await getLanguage(language), source);
}

import fs from 'node:fs';
import path from 'node:path';

const SKIP_DIRS = new Set(['node_modules', '.git', '.lake', '.build', '.dart_tool', 'build', 'dist', '.gradle']);

function toRegex(pattern) {
  let re = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*') {
      if (pattern[i + 1] === '*') {
        re += pattern[i + 2] === '/' ? '(?:.*/)?' : '.*';
        i += pattern[i + 2] === '/' ? 2 : 1;
      } else {
        re += '[^/]*';
      }
    } else if (c === '?') {
      re += '[^/]';
    } else if ('.+^${}()|[]\\'.includes(c)) {
      re += '\\' + c;
    } else {
      re += c;
    }
  }
  return new RegExp('^' + re + '$');
}

function walk(root, dir, out) {
  for (const ent of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      if (!SKIP_DIRS.has(ent.name)) walk(root, rel, out);
    } else if (ent.isFile()) {
      out.push(rel);
    }
  }
}

/** Expands glob patterns (`*`, `**`, `?`) relative to `root` into sorted relative paths. */
export function expandGlobs(root, patterns) {
  if (!patterns || patterns.length === 0) return [];
  const all = [];
  walk(root, '', all);
  const res = patterns.map(toRegex);
  return all.filter((f) => res.some((r) => r.test(f))).sort();
}

export function matchesGlob(file, patterns) {
  return (patterns ?? []).some((p) => toRegex(p).test(file));
}

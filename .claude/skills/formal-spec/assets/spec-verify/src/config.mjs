import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

/**
 * Loads `spec-verify.yaml` and the spec map it points to. Paths in the result are absolute.
 */
export function loadConfig(configPath) {
  const abs = path.resolve(configPath);
  const root = path.dirname(abs);
  const raw = YAML.parse(fs.readFileSync(abs, 'utf8')) ?? {};
  const specMapPath = path.resolve(root, raw.specMap ?? 'formal/spec-map.yaml');
  const specMap = YAML.parse(fs.readFileSync(specMapPath, 'utf8')) ?? {};
  const lean = {
    dir: path.resolve(root, raw.lean?.dir ?? 'formal'),
    modules: raw.lean?.modules ?? ['Spec'],
    namespace: raw.lean?.namespace ?? 'Spec',
    oracle: raw.lean?.oracle ?? 'spec-oracle',
  };
  const quint = {
    dir: path.resolve(root, raw.quint?.dir ?? 'formal/quint'),
    backend: process.env.SPEC_VERIFY_QUINT_BACKEND ?? raw.quint?.backend ?? 'rust',
    maxSteps: raw.quint?.maxSteps ?? 20,
    maxSamples: raw.quint?.maxSamples ?? 10000,
    verifySteps: raw.quint?.verifySteps ?? 10,
    traces: Number(process.env.SPEC_VERIFY_TRACES ?? raw.quint?.traces ?? 50),
  };
  const targets = (raw.targets ?? []).map((t) => ({
    name: t.name,
    language: t.language,
    sources: t.sources ?? [],
    tests: t.tests ?? [],
    build: t.build ?? null,
    adapter: t.adapter ?? null,
    cwd: path.resolve(root, t.cwd ?? '.'),
  }));
  const conform = {
    cases: Number(process.env.SPEC_VERIFY_CASES ?? raw.conform?.cases ?? 1000),
    seed: Number(process.env.SPEC_VERIFY_SEED ?? raw.conform?.seed ?? Date.now() % 2 ** 31),
  };
  const gates = {
    minFormalizedRatio: raw.gates?.minFormalizedRatio ?? 0,
    maxSeconds: raw.gates?.maxSeconds ?? null,
  };
  return {
    root,
    specMapPath,
    specMap: normalizeSpecMap(specMap),
    lean,
    quint,
    targets,
    rulesDir: path.resolve(root, raw.rules ?? 'verify/rules'),
    outDir: path.resolve(root, raw.outDir ?? '.spec-verify'),
    conform,
    gates,
  };
}

function normalizeSpecMap(map) {
  const out = [];
  for (const [id, v] of Object.entries(map)) {
    if (!/^[A-Z]+-\d+$/.test(id)) throw new Error(`spec-map: invalid requirement id ${id}`);
    out.push({
      id,
      title: v.title ?? '',
      level: v.level ?? 'L0',
      props: v.properties ?? [],
      lean: v.lean ?? null,
      types: v.types ?? {},
      gen: v.gen ?? {},
      quint: v.quint ?? null,
    });
  }
  return out;
}

export function levelNum(level) {
  return Number(String(level).replace(/^L/, '')) || 0;
}

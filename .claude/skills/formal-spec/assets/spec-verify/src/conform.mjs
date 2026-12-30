import fs from 'node:fs';
import path from 'node:path';
import { JsonLinesClient, run } from './proc.mjs';
import { Generator, deepEqual } from './gen.mjs';
import { fromItf, stepOf } from './itf.mjs';
import { levelNum } from './config.mjs';

function oracleArgv(cfg) {
  return [path.join(cfg.lean.dir, '.lake', 'build', 'bin', cfg.lean.oracle)];
}

function saveCounterexample(cfg, name, data) {
  const dir = path.join(cfg.outDir, 'counterexamples');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.json`);
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
  return path.relative(cfg.root, file);
}

async function expectOk(resp, what) {
  const r = await resp;
  if (!r.ok) throw new Error(`${what}: ${r.error}`);
  return r;
}

/** Checks the model against its own properties before any implementation is compared. */
async function modelCheck(cfg, oracle, req, gen, cases) {
  const out = { id: req.id, cases: 0, failures: 0, example: null };
  for (let i = 0; i < cases; i++) {
    const input = gen.ofType(`${req.lean.namespace}.Input`);
    const pre = await expectOk(oracle.request({ op: 'pre', fn: req.id, input }), 'pre');
    if (!pre.result) continue;
    const { output } = await expectOk(oracle.request({ op: 'call', fn: req.id, input }), 'model');
    out.cases++;
    for (const prop of req.props) {
      const c = await expectOk(oracle.request({ op: 'check', fn: req.id, prop, input, output }), 'check');
      if (!c.result) {
        out.failures++;
        out.example ??= saveCounterexample(cfg, `model-${req.id}-${prop}`, { prop, input, output });
      }
    }
  }
  return out;
}

async function functionConform(cfg, oracle, adapter, target, req, gen, cases) {
  const out = { id: req.id, target: target.name, kind: 'function', cases: 0, mismatches: 0, propFailures: 0, errors: 0, example: null };
  const l3 = levelNum(req.level) >= 3;
  for (let i = 0; i < cases; i++) {
    const input = gen.ofType(`${req.lean.namespace}.Input`);
    const pre = await expectOk(oracle.request({ op: 'pre', fn: req.id, input }), 'pre');
    if (!pre.result) continue;
    out.cases++;
    const actualResp = await adapter.request({ op: 'call', fn: req.id, input });
    if (!actualResp.ok) {
      out.errors++;
      out.example ??= saveCounterexample(cfg, `${target.name}-${req.id}`, { input, error: actualResp.error });
      continue;
    }
    const actual = actualResp.output;
    if (l3) {
      const { output: expected } = await expectOk(oracle.request({ op: 'call', fn: req.id, input }), 'model');
      if (!deepEqual(expected, actual)) {
        out.mismatches++;
        out.example ??= saveCounterexample(cfg, `${target.name}-${req.id}`, { input, expected, actual });
        continue;
      }
    }
    for (const prop of req.props) {
      const c = await oracle.request({ op: 'check', fn: req.id, prop, input, output: actual });
      if (!c.ok) {
        out.errors++;
        out.example ??= saveCounterexample(cfg, `${target.name}-${req.id}`, { input, actual, error: c.error });
      } else if (!c.result) {
        out.propFailures++;
        out.example ??= saveCounterexample(cfg, `${target.name}-${req.id}-${prop}`, { prop, input, actual });
      }
    }
  }
  return out;
}

function generateTraces(cfg, req, seed) {
  const dir = path.join(cfg.outDir, 'traces', req.id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const r = run('quint', [
    'run', '--mbt', '--backend', cfg.quint.backend, path.join(cfg.quint.dir, req.quint.module),
    '--n-traces', String(cfg.quint.traces), '--max-steps', String(cfg.quint.maxSteps),
    '--max-samples', String(cfg.quint.maxSamples), '--seed', String(seed),
    '--out-itf', path.join(dir, 'trace_{seq}.itf.json'),
  ], { cwd: cfg.root });
  if (r.status !== 0) throw new Error(`quint run failed for ${req.id}: ${(r.stdout + r.stderr).slice(-2000)}`);
  return fs.readdirSync(dir).filter((f) => f.endsWith('.itf.json')).sort()
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
}

async function machineConform(cfg, adapter, target, req, traces) {
  const out = { id: req.id, target: target.name, kind: 'machine', traces: traces.length, steps: 0, mismatches: 0, errors: 0, example: null };
  const stutter = new Set(req.quint.stutter ?? []);
  for (const [ti, trace] of traces.entries()) {
    const vars = trace.vars;
    const project = (s) => Object.fromEntries(vars.map((v) => [v, s[v]]));
    let resp = await adapter.request({ op: 'reset', machine: req.id });
    for (const [si, raw] of trace.states.entries()) {
      const expected = project(fromItf(raw));
      const { action, args } = stepOf(raw);
      if (si > 0) {
        if (stutter.has(action)) continue;
        resp = await adapter.request({ op: 'step', machine: req.id, action, args });
      }
      out.steps++;
      if (!resp.ok) {
        out.errors++;
        out.example ??= saveCounterexample(cfg, `${target.name}-${req.id}`, { trace: ti, step: si, action, args, error: resp.error });
        break;
      }
      const actual = project(resp.state ?? {});
      if (!deepEqual(expected, actual)) {
        out.mismatches++;
        out.example ??= saveCounterexample(cfg, `${target.name}-${req.id}`, {
          trace: ti, step: si, action, args, expected, actual,
          path: trace.states.slice(1, si + 1).map(stepOf),
        });
        break;
      }
    }
  }
  return out;
}

export async function runConform(cfg, opts = {}) {
  const started = Date.now();
  const symbols = JSON.parse(fs.readFileSync(path.join(cfg.outDir, 'symbols.json'), 'utf8'));
  const cases = opts.cases ?? cfg.conform.cases;
  const seed = opts.seed ?? cfg.conform.seed;
  const result = { seed, cases, model: [], targets: [], ok: true };
  const fnReqs = cfg.specMap.filter((r) => levelNum(r.level) >= 1 && r.lean && !r.quint);
  const machineReqs = cfg.specMap.filter((r) => r.quint);

  const oracle = new JsonLinesClient(oracleArgv(cfg));
  try {
    for (const req of fnReqs.filter((r) => levelNum(r.level) >= 3)) {
      const m = await modelCheck(cfg, oracle, req, new Generator(symbols.types, req.gen, seed), Math.min(cases, 1000));
      result.model.push(m);
      if (m.failures > 0) result.ok = false;
    }

    const traces = {};
    for (const req of machineReqs) traces[req.id] = generateTraces(cfg, req, seed);

    for (const target of cfg.targets.filter((t) => !opts.target || t.name === opts.target)) {
      if (!target.adapter) continue;
      if (target.build && !opts.noBuild) {
        const b = run(target.build[0], target.build.slice(1), { cwd: target.cwd });
        if (b.status !== 0) {
          result.targets.push({ target: target.name, buildError: (b.stdout + b.stderr).slice(-3000) });
          result.ok = false;
          continue;
        }
      }
      const adapter = new JsonLinesClient(target.adapter, { cwd: target.cwd });
      try {
        for (const req of fnReqs) {
          const r = await functionConform(cfg, oracle, adapter, target, req, new Generator(symbols.types, req.gen, seed), cases);
          result.targets.push(r);
          if (r.mismatches || r.propFailures || r.errors) result.ok = false;
        }
        for (const req of machineReqs) {
          const r = await machineConform(cfg, adapter, target, req, traces[req.id]);
          result.targets.push(r);
          if (r.mismatches || r.errors) result.ok = false;
        }
      } catch (e) {
        result.targets.push({ target: target.name, adapterError: String(e.message ?? e) });
        result.ok = false;
      } finally {
        adapter.close();
      }
    }
  } finally {
    oracle.close();
  }
  result.seconds = (Date.now() - started) / 1000;
  return result;
}

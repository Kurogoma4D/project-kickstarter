import fs from 'node:fs';
import path from 'node:path';
import { run } from './proc.mjs';

function tail(s, n = 4000) {
  return s.length > n ? s.slice(-n) : s;
}

/**
 * Builds the Lean specification, audits its theorems, exports its symbols and checks every
 * Quint module named in the spec map.
 */
export function runFormal(cfg) {
  const started = Date.now();
  const result = { lean: {}, quint: [], ok: true };

  const build = run('lake', ['build'], { cwd: cfg.lean.dir });
  result.lean.build = { ok: build.status === 0, log: build.status === 0 ? '' : tail(build.stdout + build.stderr) };
  if (!result.lean.build.ok) result.ok = false;

  if (result.lean.build.ok) {
    const nsArgs = [...cfg.lean.modules, '--ns', cfg.lean.namespace];
    const audit = run('lake', ['exe', 'speckit', 'audit', ...nsArgs], { cwd: cfg.lean.dir });
    try {
      result.lean.audit = JSON.parse(audit.stdout);
    } catch {
      result.lean.audit = { error: tail(audit.stdout + audit.stderr), total: 0, violations: 1, theorems: [] };
    }
    if (audit.status !== 0) result.ok = false;

    const sym = run('lake', ['exe', 'speckit', 'symbols', ...nsArgs], { cwd: cfg.lean.dir });
    if (sym.status === 0) {
      fs.mkdirSync(cfg.outDir, { recursive: true });
      fs.writeFileSync(path.join(cfg.outDir, 'symbols.json'), sym.stdout);
      result.lean.symbols = { ok: true };
    } else {
      result.lean.symbols = { ok: false, log: tail(sym.stdout + sym.stderr) };
      result.ok = false;
    }

    result.lean.missingTheorems = missingTheorems(cfg, result.lean.audit);
    if (result.lean.missingTheorems.length > 0) result.ok = false;
  }

  for (const req of cfg.specMap) {
    if (!req.quint) continue;
    const file = path.join(cfg.quint.dir, req.quint.module);
    const q = { id: req.id, module: req.quint.module, steps: {} };
    const backend = ['--backend', cfg.quint.backend];
    const inv = req.quint.invariant ?? 'invariants';
    const steps = [
      ['typecheck', ['typecheck', file]],
      ['test', ['test', ...backend, file]],
      ['run', ['run', ...backend, file, '--invariant', inv,
        '--max-steps', String(cfg.quint.maxSteps), '--max-samples', String(cfg.quint.maxSamples)]],
      ['verify', ['verify', file, '--invariant', inv, '--max-steps', String(cfg.quint.verifySteps)]],
    ];
    for (const [name, args] of steps) {
      if (name === 'verify' && req.quint.verify === false) continue;
      const r = run('quint', args, { cwd: cfg.root });
      q.steps[name] = { ok: r.status === 0, log: r.status === 0 ? '' : tail(r.stdout + r.stderr) };
      if (r.status !== 0) {
        result.ok = false;
        break;
      }
    }
    result.quint.push(q);
  }

  result.seconds = (Date.now() - started) / 1000;
  return result;
}

/** Theorems listed in the spec map that the compiled specification does not contain. */
function missingTheorems(cfg, audit) {
  const present = new Set((audit?.theorems ?? []).map((t) => t.name));
  const missing = [];
  for (const req of cfg.specMap) {
    for (const thm of req.lean?.theorems ?? []) {
      const full = thm.includes('.') && thm.startsWith(cfg.lean.namespace) ? thm : `${req.lean.namespace}.${thm}`;
      if (!present.has(full)) missing.push({ id: req.id, theorem: full });
    }
  }
  return missing;
}

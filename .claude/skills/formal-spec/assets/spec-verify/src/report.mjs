import fs from 'node:fs';
import path from 'node:path';
import { levelNum } from './config.mjs';

function readPart(cfg, name) {
  const f = path.join(cfg.outDir, `${name}.json`);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null;
}

function pct(n, d) {
  return d === 0 ? 1 : n / d;
}

export function buildReport(cfg) {
  const formal = readPart(cfg, 'formal');
  const ast = readPart(cfg, 'ast');
  const conform = readPart(cfg, 'conform');
  const reqs = cfg.specMap;
  const formalized = reqs.filter((r) => levelNum(r.level) >= 1);

  const theorems = formal?.lean?.audit?.theorems ?? [];
  const proven = theorems.filter((t) => !t.sorry && t.nonstandard.length === 0).length;
  const traced = formalized.filter((r) => {
    const rows = (ast?.trace ?? []).filter((x) => x.id === r.id);
    return rows.length > 0 && rows.every((x) => x.ok);
  }).length;
  const rows = conform?.targets ?? [];
  const sum = (k) => rows.reduce((a, r) => a + (r[k] ?? 0), 0);

  const metrics = {
    requirements: reqs.length,
    formalized: formalized.length,
    formalizedRatio: pct(formalized.length, reqs.length),
    theorems: theorems.length,
    provenRatio: pct(proven, theorems.length),
    tracedRatio: pct(traced, formalized.length),
    conformCases: sum('cases') + sum('steps'),
    mismatches: sum('mismatches'),
    propertyFailures: sum('propFailures') + (conform?.model ?? []).reduce((a, m) => a + m.failures, 0),
    adapterErrors: sum('errors') + rows.filter((r) => r.adapterError || r.buildError).length,
    typeMismatches: (ast?.typeChecks ?? []).filter((x) => !x.ok).length,
    ruleViolations: (ast?.rules ?? []).filter((x) => !x.ok).length,
    seconds: (formal?.seconds ?? 0) + (ast?.seconds ?? 0) + (conform?.seconds ?? 0),
  };

  const gates = [
    { name: 'formal', ok: formal?.ok === true, detail: formal ? '' : 'formal が実行されていません' },
    { name: 'ast', ok: ast?.ok === true, detail: ast ? '' : 'ast が実行されていません' },
    { name: 'conform', ok: conform?.ok === true, detail: conform ? '' : 'conform が実行されていません' },
    { name: 'formalizedRatio', ok: metrics.formalizedRatio >= cfg.gates.minFormalizedRatio,
      detail: `${metrics.formalizedRatio.toFixed(2)} / 下限 ${cfg.gates.minFormalizedRatio}` },
  ];
  if (cfg.gates.maxSeconds) {
    gates.push({ name: 'seconds', ok: metrics.seconds <= cfg.gates.maxSeconds, detail: `${metrics.seconds.toFixed(0)}s / 上限 ${cfg.gates.maxSeconds}s` });
  }

  return {
    generatedAt: new Date().toISOString(),
    ok: gates.every((g) => g.ok),
    metrics,
    gates,
    requirements: reqs.map((r) => ({ id: r.id, title: r.title, level: r.level })),
    formal,
    ast,
    conform,
  };
}

function problemLines(report) {
  const lines = [];
  const f = report.formal;
  if (f && !f.lean?.build?.ok) lines.push('- Lean のビルドが失敗しました');
  for (const t of f?.lean?.audit?.theorems ?? []) {
    if (t.sorry) lines.push(`- 定理 \`${t.name}\` が sorry に依存しています`);
    if (t.nonstandard.length) lines.push(`- 定理 \`${t.name}\` が公理 ${t.nonstandard.join(', ')} に依存しています`);
  }
  for (const m of f?.lean?.missingTheorems ?? []) lines.push(`- ${m.id} の定理 \`${m.theorem}\` がありません`);
  for (const q of f?.quint ?? []) {
    for (const [name, s] of Object.entries(q.steps)) if (!s.ok) lines.push(`- ${q.id} の quint ${name} が失敗しました`);
  }
  const a = report.ast;
  for (const t of a?.trace ?? []) {
    if (!t.ok) lines.push(`- ${t.id} (${t.target}): ${t.impl.length ? '' : '実装タグなし '}${t.tests.length ? '' : 'テストタグなし'}`.trim());
  }
  for (const u of a?.unknownTags ?? []) lines.push(`- 未定義の ${u.id} を参照するタグ (${u.file}:${u.line})`);
  for (const c of a?.typeChecks ?? []) for (const p of c.problems) lines.push(`- ${c.id} (${c.target}): ${p}`);
  for (const r of a?.rules ?? []) {
    if (r.ok) continue;
    const where = r.hits.slice(0, 3).map((h) => `${h.file}:${h.line}`).join(', ');
    lines.push(`- ルール ${r.id} (${r.target}${r.spec ? `, ${r.spec}` : ''}): ${r.message}${where ? ` [${where}]` : ''}`);
  }
  const c = report.conform;
  for (const m of c?.model ?? []) if (m.failures) lines.push(`- ${m.id} のモデルが性質を満たしません (${m.example})`);
  for (const r of c?.targets ?? []) {
    if (r.buildError) lines.push(`- ${r.target} のビルドが失敗しました`);
    if (r.adapterError) lines.push(`- ${r.target} のアダプタが失敗しました: ${r.adapterError}`);
    if (r.mismatches) lines.push(`- ${r.id} (${r.target}): モデルとの不一致 ${r.mismatches} 件 (${r.example})`);
    if (r.propFailures) lines.push(`- ${r.id} (${r.target}): 性質の違反 ${r.propFailures} 件 (${r.example})`);
    if (r.errors) lines.push(`- ${r.id} (${r.target}): エラー ${r.errors} 件 (${r.example})`);
  }
  return lines;
}

export function renderMarkdown(report) {
  const m = report.metrics;
  const p = (x) => `${(x * 100).toFixed(0)}%`;
  const out = [
    `## 仕様検証 ${report.ok ? '✅' : '❌'}`,
    '',
    '| 指標 | 値 |',
    '|---|---|',
    `| 形式化率 | ${p(m.formalizedRatio)} (${m.formalized}/${m.requirements}) |`,
    `| 証明完了率 | ${p(m.provenRatio)} (${m.theorems} 定理) |`,
    `| 追跡率 | ${p(m.tracedRatio)} |`,
    `| 適合テスト件数 | ${m.conformCases} |`,
    `| 不一致 | ${m.mismatches} |`,
    `| 性質の違反 | ${m.propertyFailures} |`,
    `| 型の不一致 | ${m.typeMismatches} |`,
    `| 構造ルール違反 | ${m.ruleViolations} |`,
    `| 検証時間 | ${m.seconds.toFixed(0)}s |`,
    '',
  ];
  const problems = problemLines(report);
  if (problems.length) out.push('### 要対応', '', ...problems, '');
  return out.join('\n');
}

export function writeReport(cfg, report) {
  fs.mkdirSync(cfg.outDir, { recursive: true });
  fs.writeFileSync(path.join(cfg.outDir, 'verification-report.json'), JSON.stringify(report, null, 2));
  const md = renderMarkdown(report);
  fs.writeFileSync(path.join(cfg.outDir, 'verification-report.md'), md);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
  return md;
}

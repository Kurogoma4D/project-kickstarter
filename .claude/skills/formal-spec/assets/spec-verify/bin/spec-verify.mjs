#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../src/config.mjs';
import { runFormal } from '../src/formal.mjs';
import { runAst } from '../src/ast.mjs';
import { runConform } from '../src/conform.mjs';
import { buildReport, writeReport } from '../src/report.mjs';

const USAGE = `usage: spec-verify <command> [options]

commands:
  formal    build the Lean spec, audit theorems, export symbols, check Quint modules
  ast       check @spec tags, type correspondence and structural rules
  conform   compare implementations with the Lean model and Quint traces
  report    write verification-report.json / .md from the results above
  all       formal, ast, conform and report in order

options:
  --config <file>   configuration file (default: spec-verify.yaml)
  --cases <n>       generated inputs per requirement and target (conform)
  --seed <n>        random seed (conform)
  --target <name>   only this target (conform)
  --no-build        skip the targets' build commands (conform)`;

function parseArgs(argv) {
  const opts = { config: 'spec-verify.yaml' };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--config') opts.config = argv[++i];
    else if (a === '--cases') opts.cases = Number(argv[++i]);
    else if (a === '--seed') opts.seed = Number(argv[++i]);
    else if (a === '--target') opts.target = argv[++i];
    else if (a === '--no-build') opts.noBuild = true;
    else rest.push(a);
  }
  return { cmd: rest[0], opts };
}

function save(cfg, name, data) {
  fs.mkdirSync(cfg.outDir, { recursive: true });
  fs.writeFileSync(path.join(cfg.outDir, `${name}.json`), JSON.stringify(data, null, 2));
  console.log(`${name}: ${data.ok ? 'ok' : 'failed'} (${data.seconds?.toFixed(1) ?? '?'}s)`);
  return data.ok;
}

async function main() {
  const { cmd, opts } = parseArgs(process.argv.slice(2));
  if (!cmd || cmd === '--help' || cmd === 'help') {
    console.log(USAGE);
    return cmd ? 0 : 2;
  }
  const cfg = loadConfig(opts.config);
  let ok = true;
  const steps = cmd === 'all' ? ['formal', 'ast', 'conform', 'report'] : [cmd];
  for (const step of steps) {
    switch (step) {
      case 'formal':
        ok = save(cfg, 'formal', runFormal(cfg)) && ok;
        break;
      case 'ast':
        ok = save(cfg, 'ast', await runAst(cfg)) && ok;
        break;
      case 'conform':
        if (!fs.existsSync(path.join(cfg.outDir, 'symbols.json'))) {
          console.error('conform: run `spec-verify formal` first');
          return 1;
        }
        ok = save(cfg, 'conform', await runConform(cfg, opts)) && ok;
        break;
      case 'report': {
        const report = buildReport(cfg);
        console.log(writeReport(cfg, report));
        ok = report.ok && ok;
        break;
      }
      default:
        console.error(`unknown command: ${step}\n\n${USAGE}`);
        return 2;
    }
  }
  return ok ? 0 : 1;
}

main().then((code) => process.exit(code), (e) => {
  console.error(e?.stack ?? String(e));
  process.exit(1);
});

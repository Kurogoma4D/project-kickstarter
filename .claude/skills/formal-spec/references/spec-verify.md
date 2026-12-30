# spec-verify

`assets/spec-verify` is a Node.js tool (Node 20+) that runs every check and writes the report.
Install its dependencies once with `npm ci --prefix .claude/skills/formal-spec/assets/spec-verify`.

```
node .claude/skills/formal-spec/assets/spec-verify/bin/spec-verify.mjs <command> [--config spec-verify.yaml]
```

| Command | What it does | Output |
|---|---|---|
| `formal` | `lake build`; `lake exe speckit audit` (theorems and their axioms); `lake exe speckit symbols` (types for input generation and type checks); for each Quint module `quint typecheck`, `test`, `run --invariant`, `verify` (Apalache) | `.spec-verify/formal.json`, `symbols.json` |
| `ast` | Tag traceability, type correspondence, structural rules | `.spec-verify/ast.json` |
| `conform` | Model self-check of L3 properties; per target, function conformance (L1 / L3) and trace replay (L2) through the adapter | `.spec-verify/conform.json`, `counterexamples/` |
| `report` | Metrics and gates; Markdown summary (also appended to `$GITHUB_STEP_SUMMARY`) | `verification-report.json`, `verification-report.md` |
| `all` | The four in order | |

Options: `--cases <n>`, `--seed <n>`, `--target <name>`, `--no-build`.
Environment: `SPEC_VERIFY_CASES`, `SPEC_VERIFY_SEED`, `SPEC_VERIFY_TRACES`, `SPEC_VERIFY_QUINT_BACKEND` (`rust` or `typescript`).
The exit status is non-zero when any check or gate fails.

## spec-verify.yaml

| Key | Meaning |
|---|---|
| `specMap` | Path of spec-map.yaml |
| `lean.dir`, `lean.modules`, `lean.namespace`, `lean.oracle` | Lake project, root modules, namespace audited, oracle executable name |
| `quint.dir`, `backend`, `maxSteps`, `maxSamples`, `verifySteps`, `traces` | Quint settings |
| `rules` | Directory of structural rules |
| `outDir` | Where results are written |
| `conform.cases`, `conform.seed` | Inputs per requirement and target, random seed |
| `gates.minFormalizedRatio`, `gates.maxSeconds` | Extra gates on the metrics |
| `targets[]` | `name`, `language`, `cwd`, `sources`, `tests` (globs from the repository root), `build` (command run before conform), `adapter` (command, run in `cwd`) |

## Metrics

| Metric | Definition |
|---|---|
| Formalized ratio | Requirements at L1+ ÷ all requirements |
| Proven ratio | Theorems without `sorry` or custom axioms ÷ all theorems |
| Traced ratio | L1+ requirements with tagged code and tests in every target ÷ L1+ requirements |
| Conformance cases | Inputs compared plus trace steps replayed |
| Mismatches / property failures / type mismatches / rule violations | Counts; each must be 0 |
| Seconds | Time spent in formal, ast and conform |

## Counterexamples

A mismatch saves the first failing case per requirement and target to `.spec-verify/counterexamples/`: the input, expected and actual output, or for a trace the actions up to the failing step. Re-run with the same `--seed` to reproduce, then add the case as a regular unit test in the target language.

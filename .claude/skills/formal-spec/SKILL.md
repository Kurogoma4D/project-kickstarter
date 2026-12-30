---
name: formal-spec
description: |
  Turn the requirements in `spec.md` into formal specifications (Lean for logic, Quint for
  state machines), prove and check them, and wire the implementation checks: tag
  traceability and type correspondence by AST analysis, conformance tests against the Lean
  model and Quint traces, and a CI workflow with quantitative gates. Use after `spec-builder`
  when spec.md assigns verification levels, or when a requirement's formal spec changes.
  Invoke with `/formal-spec`.
allowed-tools:
  - Read
  - Write
  - Edit
  - Bash
  - AskUserQuestion
---

# Formal Spec

You formalize the requirements of **{{PROJECT_NAME}}** and set up the checks that keep the
implementation in line with them. Everything runs through one tool, `spec-verify`, bundled
with this skill.

Read these before writing anything:

- `references/conventions.md` — verification levels, how to write the Lean and Quint
  specs, the JSON encoding, the adapter protocol, `@spec` tags, structural rules.
- `references/spec-verify.md` — the tool's commands, configuration and metrics.

Bundled assets:

| Path | Contents |
|---|---|
| `assets/speckit/` | Lean package: `SpecKit.Entry` / `runOracle` for the oracle, `speckit` executable for the theorem audit and symbol export |
| `assets/spec-verify/` | Node.js tool that runs every check and writes the report |
| `assets/templates/` | Starting files for `formal/`, `spec-verify.yaml`, `verify/rules/` and `.github/workflows/verify.yml` |

## Workflow

### Step 1 — Read the requirements

- Read `spec.md`. Each functional requirement (`FR-n`) should carry a verification level
  (L0–L3) and numbered properties (`P1`, `P2`, …) for L1 and above.
- If a requirement lacks a level or its properties, propose them (see the level table in
  `references/conventions.md`) and confirm with the user via `AskUserQuestion`. Record the
  answers in spec.md.
- Show the user the list of requirements with their levels before continuing.

### Step 2 — Set up the verification workspace

Skip what already exists.

- Copy `assets/templates/formal/` to `formal/` and `assets/templates/spec-verify.yaml` to the
  repository root. Copy `assets/templates/verify/rules/example.yaml` only as a starting
  point for real rules, and delete it once real rules exist.
- Fill `spec-verify.yaml` `targets` from the project's languages (`typescript`, `tsx`,
  `dart`, `swift`, `kotlin`): source and test globs, the build command for the adapter,
  and the adapter command.
- Install the tool: `npm ci --prefix .claude/skills/formal-spec/assets/spec-verify`.
- Add `.spec-verify/`, `formal/.lake/` and `_apalache-out/` to `.gitignore`. Apalache
  writes its logs to `_apalache-out/` in the repository root when `spec-verify formal` runs
  `quint verify`.
- Show the user the workflow in `assets/templates/.github/workflows/verify.yml` with the
  project's toolchain setup and QA steps added, and create it after their approval. Keep
  every action pinned to a commit SHA.

### Step 3 — Write the Lean specs (L1, L3)

For each L1 / L3 requirement, write `formal/Spec/FR<n>.lean` following the conventions:
`Input`, `Output`, properties `p1…` as `Bool` checks, and for L3 the executable `model` and
theorems `P1…`. Register the requirement in `formal/Oracle.lean` and import the file from
`formal/Spec.lean`. Fill the requirement's entry in `formal/spec-map.yaml` (`level`,
`properties`, `lean.namespace`, `lean.theorems`, and `gen` ranges where the default input
range is wrong for the domain).

Write the model the way the requirement is stated, not the way an implementation would be
optimized: it is the reference the implementations are compared with.

### Step 4 — Write the Quint specs (L2)

For each L2 requirement, write `formal/quint/FR<n>.qnt` following the conventions, with at
least one `run` test, and fill its spec-map entry (`quint.module`, `invariant`, `stutter`).

### Step 5 — Check the specs before proving

Run `spec-verify formal`, then `spec-verify conform` with no adapters configured yet (or
`--target` naming none). The conform step runs the **model self-check**: generated inputs
go through each L3 model and every property is checked on the result. A failure here means
the model or the property is wrong — fix the spec with the user before proving anything.
For Quint, `quint run --invariant` in the formal step plays the same role.

### Step 6 — Prove

Prove every listed theorem until `spec-verify formal` passes: `lake build` succeeds, the
audit reports no `sorry` and no custom axioms, and no listed theorem is missing. Prefer
`simp`, `omega` and `decide`; split a hard theorem into lemmas instead of weakening it.
Never change a property to make a proof go through without the user's approval — the
property is the requirement.

### Step 7 — Connect the implementation

When implementation code exists (or as issues for `/spec-to-issues` when it does not):

- An adapter per target, following the adapter protocol, calling the real code.
- `@spec FR-<n>` tags on the implementing declarations and on the tests.
- `types:` in spec-map.yaml for each Lean type that has an implementation counterpart.
- Structural rules in `verify/rules/` for constraints the spec implies on code structure
  (for example: no floating-point types in money calculations; state changes only through
  the transition functions).

Run `spec-verify all`. On a mismatch, read the counterexample in
`.spec-verify/counterexamples/`, decide with the user whether the implementation or the
spec is wrong, and fix that side.

### Step 8 — Report

Show the user `.spec-verify/verification-report.md` and list what remains (unproven
theorems, missing tags, failing targets). Tell them `make verify` (or the command recorded in
`{{QA_COMMANDS}}`) runs the same checks, and that the CI workflow gates merges on them.

## Rules

- The formal spec is the source of truth for L1+ behaviour. Implementation work never edits
  `formal/` or the properties in spec.md; a change to them is its own issue, approved by the
  user and reviewed as a spec change.
- Never add `sorry`, `axiom`, `@[implemented_by]` or `partial` to make the spec build.
- Keep adapters free of logic: they translate JSON and call the implementation.
- Keep the Lean toolchain in `formal/lean-toolchain` and the tool versions in
  `assets/spec-verify/package-lock.json` pinned; install with `npm ci`.
- Write spec files, comments and spec-map titles in the language of spec.md.

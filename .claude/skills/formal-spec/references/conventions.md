# Formal spec conventions

## Verification levels

| Level | Use for | Spec | Implementation check |
|---|---|---|---|
| L0 | UI, copy, configuration | Natural-language acceptance criteria | Ordinary tests |
| L1 | Pure logic with clear inputs and outputs | Lean properties (`Bool` checks of input and output) | Generated inputs; every property checked on the implementation's output |
| L2 | State transitions, concurrency, protocols | Quint state machine and invariants | Quint traces replayed against the implementation |
| L3 | Core logic where a wrong answer is costly | Lean executable model, properties and proofs | Implementation output compared with the model on generated inputs, plus L1 checks and type correspondence |

Pick by impact of a defect and by whether the behaviour can be written as a function of the input. When unsure, use L1.

## Lean (L1 / L3)

- One file per requirement: `formal/Spec/FR<n>.lean`, namespace `Spec.FR<n>`, imported from `formal/Spec.lean`.
- `Input`: a structure holding every argument. `Output`: the result type (`abbrev Output := Nat` is fine).
- Types used in `Input` / `Output` derive `ToJson, FromJson` (and `Repr`). Supported field types: `Nat`, `Int`, `Bool`, `String`, `List`, `Array`, `Option`, and structures / inductive types defined under `Spec`.
- Properties are decidable checks named `p1`, `p2`, … with type `Input → Output → Bool`, matching `P1`, `P2`, … in spec.md.
- L3 adds `def model : Input → Output` and one theorem per property, named `P1`, `P2`, …: `theorem P1 (i : Input) : p1 i (model i) = true`.
- A precondition, when inputs outside it are not meaningful, is passed to `Entry.of` as `pre`.
- Register every L1 / L3 requirement in `formal/Oracle.lean` with `Entry.of "FR-<n>" (model := …) (props := …)`.
- `sorry` and custom `axiom`s are rejected by `speckit audit`; only `propext`, `Classical.choice` and `Quot.sound` are allowed.

## Quint (L2)

- One module per requirement: `formal/quint/FR<n>.qnt`.
- `init`, one action per operation, and `step = any { … }` choosing among them. Nondeterministic arguments are introduced with `nondet` inside `step`, and their names become the argument names the adapter receives.
- Terminal states get an `idle` action that changes nothing, so the model never deadlocks. List it under `stutter` in spec-map.yaml.
- Properties are `val P1 = …` and their conjunction is `val invariants = …`.
- State variables are the state the adapter reports, with the same names.

## JSON encoding

Lean's derived encoding is the contract for every adapter.

| Lean | JSON |
|---|---|
| `Nat`, `Int` | number |
| `String`, `Bool` | string, boolean |
| `List α`, `Array α` | array |
| `Option α` | value or `null` |
| structure | object keyed by field name |
| constructor without fields | `"name"` |
| constructor with fields | `{"name": {"field": value}}` |

Quint states are converted the same way: integers become numbers, sets become sorted arrays, variants without a payload become their tag (`"Placed"`), records become objects.

## Adapter protocol

Each implementation provides one executable that reads one JSON request per line on stdin and writes one JSON response per line on stdout, in order. Every response has `"ok"`; on failure it has `"error"` instead of a result.

| Request | Response |
|---|---|
| `{"op":"call","fn":"FR-2","input":…}` | `{"ok":true,"output":…}` |
| `{"op":"reset","machine":"FR-3"}` | `{"ok":true,"state":{…}}` |
| `{"op":"step","machine":"FR-3","action":"place","args":{"amount":500}}` | `{"ok":true,"state":{…}}` |

The adapter converts JSON to the implementation's own types and calls the real code; it holds no logic of its own. Machine adapters keep one current state, replaced by `reset`.

## Tags

- Put `@spec FR-<n>` in a comment right before each implementation declaration (type, function, class) that realises the requirement, and before each test that covers it. Several ids: `@spec FR-1, FR-2`.
- `spec-verify ast` requires, for every L1+ requirement and every target, at least one tagged declaration in `sources` and one tagged test in `tests`, and rejects tags naming unknown ids.
- Types listed under `types:` in spec-map.yaml must be tagged and are compared with the Lean type: structure fields with record fields, enum constructors with enum members, constructors with fields with union variants (TypeScript discriminated unions on `kind` / `type` / `tag`, Dart and Kotlin sealed hierarchies, Swift enums with associated values). Names are compared case-insensitively without `_`; a variant name may carry its parent's name as a prefix or suffix (`PercentCoupon` for `Coupon.percent`).

## Structural rules

`verify/rules/*.yaml` holds tree-sitter queries, one rule per YAML document: `id`, `spec`, `language` (`typescript`, `tsx`, `dart`, `swift`, `kotlin`), optional `files` globs (default: the target's sources), `message`, `query`, and `mode` (`forbid` reports every match, `require` fails when nothing matches). Mark the reported node with `@hit`.

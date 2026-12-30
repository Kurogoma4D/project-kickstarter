import Lean.Data.Json

/-! FR-1 <要件名>（検証レベル L3）。 -/

namespace Spec.FR1
open Lean

structure Input where
  value : Nat
  deriving Repr, ToJson, FromJson

structure Output where
  result : Nat
  deriving Repr, DecidableEq, ToJson, FromJson

/-- 参照モデル。L1 の要件では定義しない。 -/
def model (i : Input) : Output := { result := i.value }

/-- P1: <性質を一文で>。 -/
def p1 (i : Input) (o : Output) : Bool := o.result ≤ i.value

theorem P1 (i : Input) : p1 i (model i) = true := by
  simp [p1, model]

end Spec.FR1

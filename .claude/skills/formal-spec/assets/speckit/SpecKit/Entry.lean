import Lean.Data.Json

/-!
A spec entry binds one requirement id (such as `FR-2`) to its input and output types,
its optional executable model, its precondition and its checkable properties. The oracle
works on JSON only, so every entry erases its types behind `FromJson` / `ToJson`.
-/

namespace SpecKit
open Lean

structure Entry where
  id : String
  hasModel : Bool
  props : List String
  pre : Json → Except String Bool
  call : Json → Except String Json
  check : String → Json → Json → Except String Bool

/-- Builds an entry. `model` is given for L3 requirements and left out for L1. Each property
is a decidable check of an input and the output produced for it. -/
def Entry.of {I O : Type} [FromJson I] [FromJson O] [ToJson O]
    (id : String)
    (model : Option (I → O) := none)
    (props : List (String × (I → O → Bool)) := [])
    (pre : I → Bool := fun _ => true) : Entry where
  id := id
  hasModel := model.isSome
  props := props.map (·.1)
  pre := fun j => do
    let i ← fromJson? (α := I) j
    pure (pre i)
  call := fun j => do
    match model with
    | none => throw s!"{id} has no executable model"
    | some f =>
      let i ← fromJson? (α := I) j
      pure (toJson (f i))
  check := fun p ji jo => do
    let i ← fromJson? (α := I) ji
    let o ← fromJson? (α := O) jo
    match props.find? (·.1 == p) with
    | none => throw s!"{id} has no property {p}"
    | some (_, f) => pure (f i o)

end SpecKit

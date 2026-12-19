import SpecKit.Entry

/-!
The oracle speaks the conformance protocol: one JSON request per line on stdin, one JSON
response per line on stdout.

* `{"op":"list"}`
* `{"op":"pre","fn":"FR-2","input":…}`
* `{"op":"call","fn":"FR-2","input":…}`
* `{"op":"check","fn":"FR-2","prop":"P1","input":…,"output":…}`

Every response carries `"ok"`; a failed request carries `"error"` instead of a result.
-/

namespace SpecKit
open Lean

private def fail (msg : String) : Json :=
  Json.mkObj [("ok", false), ("error", msg)]

private def okWith (fields : List (String × Json)) : Json :=
  Json.mkObj (("ok", true) :: fields)

def handle (entries : List Entry) (req : Json) : Json := Id.run do
  let op := (req.getObjValAs? String "op").toOption.getD ""
  if op == "list" then
    let items := entries.map fun e =>
      Json.mkObj [("id", e.id), ("model", e.hasModel), ("props", toJson e.props)]
    return okWith [("entries", Json.arr items.toArray)]
  let some fnId := (req.getObjValAs? String "fn").toOption
    | return fail "missing fn"
  let some e := entries.find? (·.id == fnId)
    | return fail s!"unknown fn {fnId}"
  let input := (req.getObjVal? "input").toOption.getD Json.null
  match op with
  | "pre" =>
    match e.pre input with
    | .ok b => okWith [("result", b)]
    | .error m => fail m
  | "call" =>
    match e.call input with
    | .ok o => okWith [("output", o)]
    | .error m => fail m
  | "check" =>
    let prop := (req.getObjValAs? String "prop").toOption.getD ""
    let output := (req.getObjVal? "output").toOption.getD Json.null
    match e.check prop input output with
    | .ok b => okWith [("result", b)]
    | .error m => fail m
  | other => fail s!"unknown op {other}"

/-- Runs the oracle loop until stdin closes. -/
def runOracle (entries : List Entry) : IO Unit := do
  let stdin ← IO.getStdin
  let stdout ← IO.getStdout
  repeat
    let line ← stdin.getLine
    if line.isEmpty then break
    let trimmed := line.trimAscii.toString
    if trimmed.isEmpty then continue
    let resp := match Json.parse trimmed with
      | .ok req => handle entries req
      | .error m => fail s!"invalid JSON: {m}"
    stdout.putStrLn resp.compress
    stdout.flush

end SpecKit

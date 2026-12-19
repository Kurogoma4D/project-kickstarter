import SpecKit
import Spec

open SpecKit

/-- 要件 ID ごとの入力型・出力型・モデル・性質の登録。spec-map.yaml の ID と一致させる。 -/
def entries : List Entry := [
  Entry.of "FR-1" (model := some Spec.FR1.model) (props := [("P1", Spec.FR1.p1)])
]

def main : IO Unit := runOracle entries

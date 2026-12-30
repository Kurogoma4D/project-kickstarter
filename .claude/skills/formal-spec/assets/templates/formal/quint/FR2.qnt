// FR-2 <要件名>（検証レベル L2）
module FR2 {
  type Status = Open | Closed

  var status: Status
  var count: int

  action init = all {
    status' = Open,
    count' = 0,
  }

  action add(n: int): bool = all {
    status == Open,
    n > 0,
    status' = status,
    count' = count + n,
  }

  action close: bool = all {
    status == Open,
    status' = Closed,
    count' = count,
  }

  // 終端状態では何も変わらない。spec-map.yaml の stutter に入れて適合テストでは読み飛ばす。
  action idle: bool = all {
    status == Closed,
    status' = status,
    count' = count,
  }

  action step = any {
    nondet n = 1.to(100).oneOf()
    add(n),
    close,
    idle,
  }

  // P1: <性質を一文で>
  val P1 = count >= 0
  val invariants = P1

  run addThenCloseTest =
    init.then(add(3)).then(close)
      .then(all { assert(count == 3), assert(status == Closed), idle })
}

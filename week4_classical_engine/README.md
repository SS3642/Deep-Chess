# Week 4: Classical UCI Engine

`engine.cpp` is a complete chess engine that speaks the UCI protocol.

## Search

| Technique | Detail |
|---|---|
| Principal variation search | Full window on the first move, null window on the rest, re-search on fail high |
| Iterative deepening | Depth 1, 2, 3, ... until the soft time limit; best move from the deepest finished iteration |
| Aspiration windows | From depth 4: window of ±40 cp around the last score, doubled on failure |
| Transposition table | Zobrist keyed, exact / lower / upper bounds, mate scores stored relative to ply |
| Null-move pruning | Reduction $R = 2 + \lfloor depth / 6 \rfloor$, skipped in check and in pawn-only endings |
| Late move reductions | Quiet moves from the 4th move on: 1 to 3 plies less, re-searched if they beat alpha |
| Extensions | +1 ply when in check |
| Move ordering | Hash move, promotions, MVV-LVA captures, two killer moves per ply, history heuristic |
| Quiescence search | Captures only, stand-pat cut-off, delta pruning (skip captures that cannot raise alpha) |

## Evaluation

PeSTO piece-square tables with separate midgame and endgame values, blended by game phase:

$$\text{score} = \frac{mg \cdot p + eg \cdot (24 - p)}{24}, \qquad p = \min\left(24,\; \textstyle\sum \text{phase weights of the pieces on the board}\right)$$

Phase weights: knight and bishop 1, rook 2, queen 4.

## Time management

From `wtime`/`btime`, increments and `movestogo` (30 if not given): allocation $= t / \text{mtg} + 0.75 \cdot \text{inc}$; soft limit $0.6\times$ allocation (no new iteration after it), hard limit $2.5\times$ allocation (abort the search), with a 30 ms safety margin.

## Run

```bash
g++ -O2 -std=c++17 -o deepchess_classical engine.cpp
./deepchess_classical
```

Speed: about 3 to 4.4 million positions per second on one thread, depth 15 to 20 in 3 seconds.

## In the browser

The same `engine.cpp` compiles to WebAssembly (`bash web/build.sh`); under Emscripten it exposes a `uci_command` function instead of reading standard input. That build powers the [play online page](https://ss3642.github.io/Deep-Chess/).

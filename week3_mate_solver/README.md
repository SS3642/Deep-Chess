# Week 3: Mate-in-N Puzzle Solver

Given a position, find the forced checkmate. A mate in $N$ needs a search of $2N - 1$ plies (our $N$ moves and the opponent's $N - 1$ replies).

| File | What it is |
|---|---|
| `mate_solver.py` | Readable prototype: plain negamax alpha-beta with python-chess |
| `mate_solver.cpp` | Fast version: iterative deepening, transposition table ($2^{22}$ entries by default), hash move and MVV-LVA ordering, stops at the first forced mate |
| `puzzles/mate_in_{2,3,4}.json` | 1,302 puzzles as `{FEN: solution}` |
| `puzzles/m8n{2,3,4}.txt` | The same collections in their original text form |

## Results (C++)

| Puzzles | Forced mate found | Same key move as the answer | Time per puzzle | Nodes per puzzle |
|---|---|---|---|---|
| Mate in 2 (351) | **351 / 351** | 351 | 0.41 ms | 848 |
| Mate in 3 (489) | **489 / 489** | 489 | 11.4 ms | 30,205 |
| Mate in 4 (462) | **462 / 462** | 460 | 262 ms | 661,063 |

The two mate-in-4 cases with a different key move are genuine alternative mates of the same length.
The Python prototype also solves all 351 mate-in-2 puzzles, at 13.5 ms per puzzle, so the C++ version is about 33 times faster.

![Mate solver speed](../docs/mate_solver_speed.png)

## Run

```bash
g++ -O2 -std=c++17 -o mate_solver mate_solver.cpp
./mate_solver puzzles/mate_in_4.json 7          # file, depth in plies, [TT size as a power of two]

pip install chess
python mate_solver.py --file puzzles/mate_in_2.json --mate-in 2
```

<h1 align="center">Deep Chess</h1>

<p align="center">
  <b>A UCI chess engine written from scratch in C++, built up week by week:<br>
  game theory, alpha-beta search, a mate solver, a full engine, and an NNUE evaluation.</b>
</p>

<p align="center">
  <img alt="C++17" src="https://img.shields.io/badge/C%2B%2B-17-00599C?logo=cplusplus&logoColor=white">
  <img alt="Python 3" src="https://img.shields.io/badge/Python-3.10%2B-3776AB?logo=python&logoColor=white">
  <img alt="UCI" src="https://img.shields.io/badge/protocol-UCI-4caf50">
  <img alt="NNUE" src="https://img.shields.io/badge/eval-NNUE%20%7C%20PeSTO-ff7043">
  <img alt="Report" src="https://img.shields.io/badge/report-PDF-b31b1b">
  <a href="https://ss3642.github.io/Deep-Chess/"><img alt="Play online" src="https://img.shields.io/badge/play-online-38e1c8"></a>
</p>

<p align="center"><b>Play it online:</b> <a href="https://ss3642.github.io/Deep-Chess/">ss3642.github.io/Deep-Chess</a></p>

<p align="center">
  <img src="docs/mate_in_2_example.png" width="760" alt="A mate in 2 puzzle and the line the solver finds">
</p>

---

## Play it online

**[ss3642.github.io/Deep-Chess](https://ss3642.github.io/Deep-Chess/)** runs the classical engine (the stronger of the two) directly in the browser. The same `engine.cpp` is compiled to WebAssembly with Emscripten and searches inside a web worker, so nothing is sent to a server.

| Feature | Details |
|---|---|
| **Play** | As White, Black or a random side; 5 levels from beginner (depth 1 with random moves) to full strength |
| **Clocks** | Untimed, 1 min, 3 + 2, 5 min, 10 + 5; at full strength the engine manages its own time |
| **Mate puzzles** | 1,302 positions from the Week 3 sets; find the forced mate while DeepChess defends with its best reply |
| **Analysis mode** | Evaluation bar, depth, speed, best line in algebraic notation and a best move arrow |
| **Tools** | Hint, take back, flip board, copy PGN |
| **Downloads** | Prebuilt Windows and Linux UCI engines for any chess GUI |

<p align="center"><img src="docs/site_preview.png" width="760" alt="The DeepChess web app"></p>

## Highlights

| | |
|---|---|
| **Mate solver** | Finds a forced mate in **all 1,302** mate-in-2, 3 and 4 puzzles (0.4 ms, 11 ms and 262 ms per puzzle) |
| **Classical engine** | About **4 million positions per second**, depth 15 to 20 in 3 seconds on one thread |
| **NNUE engine** | 768 → 2×256 → 1 network trained on Stockfish-labelled positions; plays **level with the hand-tuned evaluation at equal depth** |
| **Protocol** | Standard UCI, so it plays in Cute Chess, Arena, En Croissant or any UCI GUI |
| **Search** | Ablation study: late move reductions alone save 19×, null move + LMR together 291× |
| **Write-up** | 20 page illustrated handbook with board diagrams and annotated games: [`report/Deep_Chess_Report.pdf`](report/Deep_Chess_Report.pdf) |

## Roadmap

| Stage | Folder | What I built |
|---|---|---|
| 1 | [`week1_game_theory`](week1_game_theory/) | Two-player game theory; dynamic programming solution to the *Pick 1 or 2 numbers* game (15/15 tests) |
| 2 | [`week2_tictactoe_notakto`](week2_tictactoe_notakto/) | Tic-tac-toe solved by backward induction, Notakto solved with alpha-beta and memoised minimax |
| 3 | [`week3_mate_solver`](week3_mate_solver/) | Mate-in-N solver in Python (prototype) and C++ (transposition table, move ordering) |
| 4 | [`week4_classical_engine`](week4_classical_engine/) | Complete UCI engine: PVS, null move, LMR, quiescence, PeSTO tapered evaluation, time management |
| 5 | [`final_nnue_engine`](final_nnue_engine/) | The same search driven by an NNUE evaluation loaded from `net.bin` |

## Results

<p align="center"><img src="docs/match_results.png" width="720" alt="Match results between the NNUE and classical engines"></p>

* **Equal depth (6 plies):** NNUE 15 wins, 7 draws, 18 losses. The network evaluates positions about as well as the PeSTO tables.
* **Equal time (0.1 s per move):** the classical engine wins 37 of 40 (32 of 40 in a repeat run; timed games vary). The network is recomputed from scratch at every node, so the NNUE engine searches 13 to 19 times fewer positions per second in the middlegame.

All match games are in [`games/`](games/) as PGN files.

<p align="center"><img src="docs/engine_speed.png" width="720" alt="Search speed of both engines"></p>

<p align="center"><img src="docs/ablation.png" width="720" alt="Nodes needed with each search technique switched off"></p>

Each bar is the engine rebuilt with one technique switched off, searching 8 positions to depth 10. Switching off quiescence search saves nodes but costs about 470 Elo (1 win, 3 draws, 36 losses against the full engine).

<p align="center"><img src="docs/heat_knight.png" width="680" alt="Where a knight is strong: PeSTO table and NNUE"></p>

<p align="center"><img src="docs/mate_solver_speed.png" width="720" alt="Mate solver speed by puzzle length"></p>

All numbers were measured on a 2 core Linux machine with `g++ -O2`; see the report for the method.

## Engine features

**Search** (both engines)
* Negamax alpha-beta with principal variation search
* Iterative deepening with aspiration windows
* Transposition table with Zobrist keys (64 MB default, UCI `Hash` option)
* Null-move pruning, late move reductions, check extension, mate distance pruning
* Move ordering: hash move, MVV-LVA captures, promotions, two killer moves per ply, history heuristic
* Quiescence search with delta pruning
* Draw detection: repetition, fifty-move rule, insufficient material
* Time management from `wtime`, `btime`, increments and `movestogo`

**Evaluation**
* Classical: PeSTO midgame and endgame piece-square tables, tapered by game phase
* NNUE: 768 inputs (piece × colour × square) per perspective, 256 hidden units, clipped ReLU, 512 → 1 output, trained on positions labelled with Stockfish evaluations; falls back to PeSTO if `net.bin` is missing

## Quick start

**Build** (Linux, macOS, WSL, or MSYS2 on Windows):

```bash
make                 # builds build/mate_solver, build/deepchess_classical, build/deepchess_nnue
```

Without `make`:

```bash
g++ -O2 -std=c++17 -o mate_solver        week3_mate_solver/mate_solver.cpp
g++ -O2 -std=c++17 -o deepchess_classical week4_classical_engine/engine.cpp
g++ -O2 -std=c++17 -o deepchess_nnue      final_nnue_engine/engine_nnue.cpp
```

**Play against it:** add `build/deepchess_nnue` or `build/deepchess_classical` as a UCI engine in any chess GUI. Keep `net.bin` next to the NNUE executable (`make` copies it there).

**Talk to it directly:**

```text
$ ./build/deepchess_classical
uci
position startpos moves e2e4
go movetime 1000
```

**Solve puzzles:**

```bash
cd week3_mate_solver
../build/mate_solver puzzles/mate_in_3.json 5        # file, depth in plies (2N - 1 for mate in N)
pip install -r ../requirements.txt
python mate_solver.py --file puzzles/mate_in_2.json --mate-in 2
```

**Rebuild the web version** (needs Emscripten):

```bash
bash web/build.sh                  # writes docs/engine/engine.js and engine.wasm
cd docs && python -m http.server   # then open http://localhost:8000
```

**Run an engine match:**

```bash
python tools/run_match.py --engine-a build/deepchess_nnue --engine-b build/deepchess_classical --movetime 100
python tools/run_match.py --engine-a build/deepchess_nnue --engine-b build/deepchess_classical --depth 6 --pgn games.pgn
```

## Repository layout

```
Deep-Chess/
├── week1_game_theory/          game theory notes and the Pick 1 or 2 exercise
├── week2_tictactoe_notakto/    tic-tac-toe and Notakto solvers, pygame board
├── week3_mate_solver/          mate-in-N solvers (Python and C++) and 1,302 puzzles
├── week4_classical_engine/     UCI engine with PeSTO evaluation
├── final_nnue_engine/          UCI engine with NNUE evaluation and net.bin
├── tools/run_match.py          engine vs engine match runner (optionally saves PGN)
├── games/                      all match games as PGN
├── third_party/chess.hpp       board and move generation library (MIT)
├── report/                     project report (PDF and LaTeX source)
├── docs/                       website (GitHub Pages) and the figures used in this README
├── web/build.sh                compiles the engine to WebAssembly for the website
└── Makefile
```

## Acknowledgements

* Project structure and weekly problems from the mentors of [aradhana148/Deep-Chess](https://github.com/aradhana148/Deep-Chess)
* Board representation and move generation: [Disservin/chess-library](https://github.com/Disservin/chess-library) (MIT licence)
* Piece-square tables: PeSTO by Ronald Friederich
* Website: [cm-chessboard](https://github.com/shaack/cm-chessboard) (MIT), [chess.js](https://github.com/jhlywa/chess.js) (BSD-2), pieces by Cburnett (CC BY-SA 3.0)
* Game theory notes: CS 217 lecture notes by Prof. Swaprava Nath (IIT Bombay)

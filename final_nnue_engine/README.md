# Final Engine: NNUE Evaluation

`engine_nnue.cpp` is the Week 4 engine with the hand-written evaluation replaced by a neural network.
Search, time management and UCI handling are unchanged, which makes the comparison between the two engines clean.

## Network

| Layer | Shape | Notes |
|---|---|---|
| Input | 768 per perspective | one-hot (colour, piece type, square); Black's view mirrors the board vertically and swaps colours |
| Hidden | 256 per perspective | shared weights $W_0$, bias $b_0$, clipped ReLU to $[0, 1]$ |
| Output | 512 → 1 | side-to-move half first, then the opponent's half; result in centipawns, clamped to ±30,000 |

$$y = b_1 + \sum_{h} W_1[h]\,\mathrm{CReLU}(a^{\text{stm}}_h) + \sum_{h} W_1[256 + h]\,\mathrm{CReLU}(a^{\text{opp}}_h), \qquad a = b_0 + \sum_{\text{active features } f} W_0[f]$$

The network was trained by supervised learning on positions labelled with Stockfish evaluations; the trained weights are in `net.bin`.

`net.bin` layout (little-endian): `int32 H, int32 IN, float W0[IN·H], float b0[H], float W1[2H], float b1`.
The engine looks for `net.bin` in the working folder and then next to the executable; without it, it falls back to the PeSTO evaluation.

## How it compares

| | Classical | NNUE |
|---|---|---|
| Speed (start position, 3 s) | 4.0 M positions/s, depth 15 | 0.21 M positions/s, depth 10 |
| Match at equal depth 6 (40 games) | 18 wins, 7 draws | 15 wins |
| Match at 0.1 s per move (40 games) | 37 wins, 3 draws | 0 wins |

The network evaluates as well as the tuned tables, but the accumulator $a$ is rebuilt from every piece at every node.
Updating it incrementally (subtract the moved piece's old feature, add the new one) is the "efficiently updatable" part of NNUE and the clear next step.

## Run

```bash
g++ -O2 -std=c++17 -o deepchess_nnue engine_nnue.cpp
./deepchess_nnue        # prints "info string NNUE net.bin loaded (H=256)" on start
```

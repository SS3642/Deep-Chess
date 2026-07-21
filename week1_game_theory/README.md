# Week 1: Two-Player Game Theory

## Reading

| File | Topic |
|---|---|
| `reading_material/gt1.pdf` | Two player competitive games, minimax |
| `reading_material/gt2.pdf` | Sequential and simultaneous move games, backward induction |
| `reading_material/gt3.pdf` | Normal form game representation |

CS 217 lecture notes by Prof. Swaprava Nath (IIT Bombay).

## Exercise: Pick 1 or 2 numbers

Two players take turns removing the first one or two numbers from a row and add them to their score. Both play optimally. Who wins?

**Solution** (`exercise/autograder.cpp`, function `solve`): dynamic programming from the back of the array.
Let $d_i$ be the best score difference the player to move can achieve on the suffix starting at $i$:

$$d_i = \max\left(a_i - d_{i+1},\; a_i + a_{i+1} - d_{i+2}\right), \qquad d_n = 0,\; d_{n-1} = a_{n-1}$$

Player 1 wins if $d_0 > 0$, Player 2 if $d_0 < 0$, otherwise it is a draw. This runs in $O(n)$ time instead of the exponential brute force.

```bash
cd exercise
g++ -O2 autograder.cpp -o autograder
./autograder          # Passed 15 / 15 testcases.
```

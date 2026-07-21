# Week 2: Tic-Tac-Toe and Notakto

Problem statement: [`problem_statement.pdf`](problem_statement.pdf)

| File | Game | Method | Result |
|---|---|---|---|
| `q1.py` | Tic-tac-toe | Backward induction over the full game tree; writes optimal policies `policy_x.json` and `policy_o.json` | Game value **0** (a draw with perfect play); policies cover 180,361 X and 114,417 O histories |
| `q2.py` | Notakto (2 boards, both players play X, completing a line kills a board, the player who kills the last board loses) | Alpha-beta pruning, and minimax memoised on board positions | Game value **-1**: the **second player wins** with perfect play; 202,500 distinct positions, solved in about 4 s with memoisation |
| `play_tictactoe.py` | Tic-tac-toe | Pygame board to play against the saved policies | |

```bash
pip install pygame
python q1.py                 # writes the two policy files (a few seconds)
python play_tictactoe.py     # play against the solved policy
python q2.py                 # Notakto value
```

`q2.py` first runs plain alpha-beta and records every visited history, as the assignment requires; on two boards that list grows very large (it runs out of memory on an 8 GB machine). The memoised `maxmin` function at the end of the file gets the same value in seconds.

"""Mate-in-N puzzle solver in pure Python (plain alpha-beta, no evaluation needed).

The fast version of the same idea is mate_solver.cpp; this file is the readable prototype.

Usage (from this folder):
    python mate_solver.py --file puzzles/mate_in_2.json --mate-in 2
"""

import argparse  # command line options, e.g. parser.add_argument("--file", default="x.json")
import json  # reads the puzzle files, json.load(file) turns JSON text into a dict
import time  # wall clock timing, time.perf_counter() returns seconds as a float

import chess  # python-chess: board, legal moves and SAN notation


class EngineSolver:
    """Finds a forced mate with a negamax alpha-beta search."""

    def __init__(self):
        """Set the two score constants used by the search."""
        self.INF = int(1e9)  # larger than any real score
        self.MATE_SCORE = int(1e8)  # score for delivering mate; faster mates score higher

    def solve_puzzle(self, fen, depth):
        """Return the best line (list of chess.Move) found within `depth` plies from position `fen`."""
        board = chess.Board(fen)  # build the board from the FEN string
        score, pv_line = self._alpha_beta(board, depth, -self.INF, self.INF)  # full-width search
        return pv_line  # principal variation: the best line for both sides

    def _alpha_beta(self, board, depth, alpha, beta):
        """Negamax with alpha-beta pruning. Returns (score for the side to move, best line)."""
        if board.is_checkmate():  # side to move has been mated
            return -self.MATE_SCORE + (100 - depth), []  # losing score; (100 - depth) makes quicker mates worse for the loser
        if board.is_stalemate() or board.is_insufficient_material():  # drawn position
            return 0, []  # draw scores zero
        if depth == 0:  # out of search depth and no mate yet
            return 0, []  # only mates matter here, so everything else is neutral

        best_score = -self.INF  # best score found so far at this node
        best_line = []  # line that produced it
        for move in board.legal_moves:  # try every legal move
            board.push(move)  # make the move, board.push(move)
            score, line = self._alpha_beta(board, depth - 1, -beta, -alpha)  # opponent's best reply
            score = -score  # negamax: the opponent's gain is our loss
            board.pop()  # undo the move, board.pop()
            if score > best_score:  # new best move
                best_score = score  # remember its score
                best_line = [move] + line  # and the line it leads to
            alpha = max(alpha, best_score)  # raise the lower bound
            if alpha >= beta:  # the opponent will never allow this line
                break  # prune the remaining moves
        return best_score, best_line  # result for this node


def line_to_san(fen, moves):
    """Convert a list of moves to one SAN string such as 'Rxh7+ Kxh7 Rh5#'."""
    board = chess.Board(fen)  # fresh board for notation
    sans = []  # collected move strings
    for move in moves:  # walk through the line
        sans.append(board.san(move))  # board.san(move) gives standard notation like 'Nf3+'
        board.push(move)  # play it so the next move is written from the right position
    return " ".join(sans), board.is_checkmate()  # the text and whether the line ends in mate


def first_move_of(solution):
    """First move of an answer-key line, without move numbers, e.g. '1. Rxg7+ Kxg7' gives 'Rxg7+'."""
    for token in solution.split():  # walk through the words of the answer
        token = token.lstrip(".")  # drop dots in black-to-move answers such as '...Bc3+'
        if token and not token[0].isdigit():  # skip move numbers such as '1.'
            return token.replace("/", "=")  # some files write promotions as e8/Q instead of e8=Q
    return ""  # empty answer


def main():
    """Solve every puzzle in a file and print a summary."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)  # CLI
    parser.add_argument("--file", default="puzzles/mate_in_2.json", help="JSON file mapping FEN to solution")  # input
    parser.add_argument("--mate-in", type=int, default=2, help="N in mate-in-N")  # puzzle length
    args = parser.parse_args()  # read the options

    with open(args.file, "r") as fh:  # open the puzzle file
        puzzles = json.load(fh)  # dict: FEN -> expected solution
    depth = 2 * args.mate_in - 1  # a mate in N needs N of our moves and N-1 replies

    engine = EngineSolver()  # the searcher
    mates = matches = 0  # counters
    start = time.perf_counter()  # start the clock
    for i, (fen, expected) in enumerate(puzzles.items(), start=1):  # every puzzle
        line = engine.solve_puzzle(fen, depth)  # search
        san, is_mate = line_to_san(fen, line)  # readable line and whether it mates
        same_first = san.split(" ")[0] == first_move_of(expected) if san else False  # same key move as the answer
        mates += int(is_mate)  # count forced mates found
        matches += int(same_first)  # count answer-key matches
        status = "OK  " if is_mate else "MISS"  # one word verdict
        print(f"[{i}/{len(puzzles)}] {status} {san:30s} expected: {expected}")  # progress line
    elapsed = time.perf_counter() - start  # total time

    print("-" * 50)  # separator
    print(f"Forced mate found : {mates}/{len(puzzles)}")  # main metric
    print(f"Same first move   : {matches}/{len(puzzles)}")  # agreement with the answer key
    print(f"Time              : {elapsed:.1f} s ({elapsed / len(puzzles) * 1000:.1f} ms per puzzle)")  # speed


if __name__ == "__main__":  # run only when called as a script
    main()  # entry point

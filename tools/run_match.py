"""Play a match between two UCI engines and print the score.

Each opening is played twice with colours swapped, so neither engine gets an unfair start.

Usage (from the repository root, after building the engines with make):
    python tools/run_match.py --engine-a build/deepchess_nnue --engine-b build/deepchess_classical --movetime 100
    python tools/run_match.py --engine-a build/deepchess_nnue --engine-b build/deepchess_classical --depth 5 --pgn games.pgn
"""

import argparse  # reads command line options, e.g. parser.add_argument("--name", default=...)
import math  # log10 for the Elo estimate
from pathlib import Path  # file paths that work on every operating system

import chess  # board representation and move legality (python-chess)
import chess.engine  # talks to UCI engines, e.g. chess.engine.SimpleEngine.popen_uci(path)
import chess.pgn  # writes games in PGN, the standard text format for chess games

OPENINGS = [  # short, balanced opening lines written in UCI notation (from square + to square)
    "e2e4 e7e5 g1f3 b8c6 f1b5",  # Ruy Lopez
    "e2e4 e7e5 g1f3 b8c6 f1c4",  # Italian Game
    "e2e4 c7c5 g1f3 d7d6 d2d4",  # Sicilian, open
    "e2e4 c7c5 b1c3 b8c6 g2g3",  # Sicilian, closed
    "e2e4 e7e6 d2d4 d7d5 b1c3",  # French
    "e2e4 c7c6 d2d4 d7d5 e4e5",  # Caro-Kann, advance
    "e2e4 d7d6 d2d4 g8f6 b1c3",  # Pirc
    "e2e4 d7d5 e4d5 d8d5 b1c3",  # Scandinavian
    "d2d4 d7d5 c2c4 e7e6 b1c3",  # Queen's Gambit Declined
    "d2d4 d7d5 c2c4 d5c4 g1f3",  # Queen's Gambit Accepted
    "d2d4 d7d5 c2c4 c7c6 g1f3",  # Slav
    "d2d4 g8f6 c2c4 g7g6 b1c3",  # King's Indian
    "d2d4 g8f6 c2c4 e7e6 b1c3",  # Nimzo-Indian setup
    "d2d4 g8f6 c2c4 e7e6 g1f3",  # Queen's Indian setup
    "d2d4 f7f5 g2g3 g8f6 f1g2",  # Dutch
    "c2c4 e7e5 b1c3 g8f6 g1f3",  # English
    "c2c4 c7c5 g1f3 b8c6 b1c3",  # Symmetrical English
    "g1f3 d7d5 g2g3 g8f6 f1g2",  # Reti
    "e2e4 e7e5 f2f4 e5f4 g1f3",  # King's Gambit
    "e2e4 g7g6 d2d4 f8g7 b1c3",  # Modern Defence
]  # end of the opening list


def start_engine(path):
    """Launch one UCI engine, running it from its own folder so it finds files such as net.bin."""
    exe = Path(path).resolve()  # absolute path to the executable
    return chess.engine.SimpleEngine.popen_uci(str(exe), cwd=str(exe.parent))  # start it and do the UCI handshake


def play_game(white, black, opening, limit, max_plies):
    """Play one game from an opening line. Returns (result, board), result as '1-0', '0-1' or '1/2-1/2'."""
    board = chess.Board()  # standard starting position
    for uci in opening.split():  # play the opening moves
        board.push_uci(uci)  # board.push_uci("e2e4") makes the move on the board
    while not board.is_game_over(claim_draw=True):  # stop at mate, stalemate, repetition, 50 moves or dead position
        if board.ply() >= max_plies:  # very long game: call it a draw
            return "1/2-1/2", board  # adjudicated draw
        engine = white if board.turn == chess.WHITE else black  # pick the side to move
        result = engine.play(board, limit)  # ask the engine for a move
        board.push(result.move)  # make that move
    return board.result(claim_draw=True), board  # final result string and the finished game


def elo_difference(score):
    """Elo difference implied by a score fraction between 0 and 1 (logistic model)."""
    if score <= 0.0 or score >= 1.0:  # the formula is undefined at a perfect score
        return float("nan")  # no finite estimate
    return -400.0 * math.log10(1.0 / score - 1.0)  # standard Elo formula


def main():
    """Run the whole match and print a summary table."""
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)  # CLI
    parser.add_argument("--engine-a", required=True, help="first engine executable")  # engine A
    parser.add_argument("--engine-b", required=True, help="second engine executable")  # engine B
    parser.add_argument("--movetime", type=int, default=100, help="milliseconds per move")  # time control
    parser.add_argument("--depth", type=int, default=0, help="fixed search depth instead of a time limit")  # depth control
    parser.add_argument("--max-plies", type=int, default=300, help="adjudicate a draw after this many plies")  # length cap
    parser.add_argument("--pgn", default="", help="save every game to this PGN file")  # optional game record
    args = parser.parse_args()  # read the options

    if args.depth > 0:  # equal depth: compares evaluation quality, ignoring speed
        limit = chess.engine.Limit(depth=args.depth)  # chess.engine.Limit(depth=n) searches n plies per move
    else:  # equal time: compares overall playing strength
        limit = chess.engine.Limit(time=args.movetime / 1000.0)  # chess.engine.Limit(time=s) thinks s seconds per move
    a = start_engine(args.engine_a)  # launch engine A
    b = start_engine(args.engine_b)  # launch engine B
    wins = draws = losses = 0  # counted from engine A's point of view
    try:  # make sure both engines are closed even if something fails
        for i, opening in enumerate(OPENINGS, start=1):  # every opening
            for a_is_white in (True, False):  # both colours
                white, black = (a, b) if a_is_white else (b, a)  # assign sides
                res, board = play_game(white, black, opening, limit, args.max_plies)  # play the game
                if args.pgn:  # keep a record of the game
                    game = chess.pgn.Game.from_board(board)  # chess.pgn.Game.from_board(board) turns the move list into a game
                    game.headers["White"] = Path(args.engine_a if a_is_white else args.engine_b).stem  # white engine name
                    game.headers["Black"] = Path(args.engine_b if a_is_white else args.engine_a).stem  # black engine name
                    game.headers["Round"] = f"{i}.{1 if a_is_white else 2}"  # opening number and colour
                    game.headers["Result"] = res  # final result
                    with open(args.pgn, "a") as fh:  # append to the PGN file
                        print(game, file=fh, end="\n\n")  # print(obj, file=f) writes the text form of the game
                if res == "1/2-1/2":  # draw
                    draws += 1  # count it
                elif (res == "1-0") == a_is_white:  # engine A won
                    wins += 1  # count it
                else:  # engine A lost
                    losses += 1  # count it
                colour = "white" if a_is_white else "black"  # for the progress line
                print(f"opening {i:2d}, A as {colour}: {res}   running +{wins} ={draws} -{losses}", flush=True)  # progress
    finally:  # always runs
        a.quit()  # stop engine A
        b.quit()  # stop engine B

    games = wins + draws + losses  # total games played
    score = (wins + 0.5 * draws) / games  # points per game for engine A
    print("-" * 50)  # separator
    print(f"A: {args.engine_a}")  # which engine was A
    print(f"B: {args.engine_b}")  # which engine was B
    print(f"Games {games}: A wins {wins}, draws {draws}, A losses {losses}")  # raw counts
    print(f"Score for A: {score:.3f}  (about {elo_difference(score):+.0f} Elo)")  # summary


if __name__ == "__main__":  # run only when called as a script
    main()  # entry point

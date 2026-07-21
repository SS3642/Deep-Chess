#include <cstdint>
#include <cstring>
#include <string>
#include <vector>
#include <sstream>
#include <iostream>
#include <chrono>
#include <algorithm>

#include "../third_party/chess.hpp"

using namespace chess;
using namespace std;

#include <cstdio>

struct NNUENet {
    int H = 0, IN = 0;
    std::vector<float> W0, b0, W1;
    float b1 = 0;
    bool loaded = false;
    bool load(const char* path) {
        FILE* f = fopen(path, "rb");
        if (!f) return false;
        int32_t h, in;
        if (fread(&h,4,1,f)!=1 || fread(&in,4,1,f)!=1) { fclose(f); return false; }
        H=h; IN=in;
        W0.resize((size_t)IN*H); b0.resize(H); W1.resize(2*H);
        if (fread(W0.data(),4,W0.size(),f)!=W0.size()) { fclose(f); return false; }
        if (fread(b0.data(),4,b0.size(),f)!=b0.size()) { fclose(f); return false; }
        if (fread(W1.data(),4,W1.size(),f)!=W1.size()) { fclose(f); return false; }
        if (fread(&b1,4,1,f)!=1) { fclose(f); return false; }
        fclose(f); loaded=true; return true;
    }
};
static NNUENet g_net;

static inline int nnFeat(int persp,int pc,int pt,int sq){ if(persp==1){sq^=56;pc^=1;} return pc*384+pt*64+sq; }
static inline float nnRelu(float x){ return x<0?0.f:(x>1?1.f:x); }

static int nnueEval(const Board& b){
    const int H=g_net.H;
    static thread_local std::vector<float> aw, ab;
    aw.assign(H, 0.f); ab.assign(H, 0.f);
    for(int h=0;h<H;++h){ aw[h]=g_net.b0[h]; ab[h]=g_net.b0[h]; }
    for(int pt=0;pt<6;++pt) for(int c=0;c<2;++c){
        Bitboard bb=b.pieces((PieceType)(PieceType::underlying)pt,(Color)(Color::underlying)c);
        while(!bb.empty()){
            int sq=bb.pop();
            const float* ww=&g_net.W0[(size_t)nnFeat(0,c,pt,sq)*H];
            const float* wb=&g_net.W0[(size_t)nnFeat(1,c,pt,sq)*H];
            for(int h=0;h<H;++h){ aw[h]+=ww[h]; ab[h]+=wb[h]; }
        }
    }
    bool w=b.sideToMove()==Color::WHITE;
    const std::vector<float>& own=w?aw:ab; const std::vector<float>& opp=w?ab:aw;
    float y=g_net.b1;
    for(int h=0;h<H;++h) y+=nnRelu(own[h])*g_net.W1[h];
    for(int h=0;h<H;++h) y+=nnRelu(opp[h])*g_net.W1[H+h];
    if(y> 30000) y= 30000; if(y<-30000) y=-30000;
    return (int)y;
}

static const string ENGINE_NAME = "DeepChess NNUE 1.0";
static const string ENGINE_AUTH = "Sanidhya";

constexpr int MATE     = 32000;
constexpr int MATE_IN  = MATE - 256;
constexpr int INF      = 32001;
constexpr int MAX_PLY  = 64;

enum : uint8_t { TT_NONE = 0, TT_EXACT, TT_LOWER, TT_UPPER };

struct TTEntry {
    uint64_t key   = 0;
    int16_t  score = 0;
    Move     move  = Move::NO_MOVE;
    uint8_t  depth = 0;
    uint8_t  flag  = TT_NONE;
};

static int MG_VAL[6] = { 82, 337, 365, 477, 1025, 0 };
static int EG_VAL[6] = { 94, 281, 297, 512,  936, 0 };
static int PHASE_INC[6] = { 0, 1, 1, 2, 4, 0 };

static int MG_PST[6][64] = {
{0,0,0,0,0,0,0,0,98,134,61,95,68,126,34,-11,-6,7,26,31,65,56,25,-20,-14,13,6,21,23,12,17,-23,-27,-2,-5,12,17,6,10,-25,-26,-4,-4,-10,3,3,33,-12,-35,-1,-20,-23,-15,24,38,-22,0,0,0,0,0,0,0,0},
{-167,-89,-34,-49,61,-97,-15,-107,-73,-41,72,36,23,62,7,-17,-47,60,37,65,84,129,73,44,-9,17,19,53,37,69,18,22,-13,4,16,13,28,19,21,-8,-23,-9,12,10,19,17,25,-16,-29,-53,-12,-3,-1,18,-14,-19,-105,-21,-58,-33,-17,-28,-19,-23},
{-29,4,-82,-37,-25,-42,7,-8,-26,16,-18,-13,30,59,18,-47,-16,37,43,40,35,50,37,-2,-4,5,19,50,37,37,7,-2,-6,13,13,26,34,12,10,4,0,15,15,15,14,27,18,10,4,15,16,0,7,21,33,1,-33,-3,-14,-21,-13,-12,-39,-21},
{32,42,32,51,63,9,31,43,27,32,58,62,80,67,26,44,-5,19,26,36,17,45,61,16,-24,-11,7,26,24,35,-8,-20,-36,-26,-12,-1,9,-7,6,-23,-45,-25,-16,-17,3,0,-5,-33,-44,-16,-20,-9,-1,11,-6,-71,-19,-13,1,17,16,7,-37,-26},
{-28,0,29,12,59,44,43,45,-24,-39,-5,1,-16,57,28,54,-13,-17,7,8,29,56,47,57,-27,-27,-16,-16,-1,17,-2,1,-9,-26,-9,-10,-2,-4,3,-3,-14,2,-11,-2,-5,2,14,5,-35,-8,11,2,8,15,-3,1,-1,-18,-9,10,-15,-25,-31,-50},
{-65,23,16,-15,-56,-34,2,13,29,-1,-20,-7,-8,-4,-38,-29,-9,24,2,-16,-20,6,22,-22,-17,-20,-12,-27,-30,-25,-14,-36,-49,-1,-27,-39,-46,-44,-33,-51,-14,-14,-22,-46,-44,-30,-15,-27,1,7,-8,-64,-43,-16,9,8,-15,36,12,-54,8,-28,24,14}
};
static int EG_PST[6][64] = {
{0,0,0,0,0,0,0,0,178,173,158,134,147,132,165,187,94,100,85,67,56,53,82,84,32,24,13,5,-2,4,17,17,13,9,-3,-7,-7,-8,3,-1,4,7,-6,1,0,-5,-1,-8,13,8,8,10,13,0,2,-7,0,0,0,0,0,0,0,0},
{-58,-38,-13,-28,-31,-27,-63,-99,-25,-8,-25,-2,-9,-25,-24,-52,-24,-20,10,9,-1,-9,-19,-41,-17,3,22,22,22,11,8,-18,-18,-6,16,25,16,17,4,-18,-23,-3,-1,15,10,-3,-20,-22,-42,-20,-10,-5,-2,-20,-23,-44,-29,-51,-23,-15,-22,-18,-50,-64},
{-14,-21,-11,-8,-7,-9,-17,-24,-8,-4,7,-12,-3,-13,-4,-14,2,-8,0,-1,-2,6,0,4,-3,9,12,9,14,10,3,2,-6,3,13,19,7,10,-3,-9,-12,-3,8,10,13,3,-7,-15,-14,-18,-7,-1,4,-9,-15,-27,-23,-9,-23,-5,-9,-16,-5,-17},
{13,10,18,15,12,12,8,5,11,13,13,11,-3,3,8,3,7,7,7,5,4,-3,-5,-3,4,3,13,1,2,1,-1,2,3,5,8,4,-5,-6,-8,-11,-4,0,-5,-1,-7,-12,-8,-16,-6,-6,0,2,-9,-9,-11,-3,-9,2,3,-1,-5,-13,4,-20},
{-9,22,22,27,27,19,10,20,-17,20,32,41,58,25,30,0,-20,6,9,49,47,35,19,9,3,22,24,45,57,40,57,36,-18,28,19,47,31,34,39,23,-16,-27,15,6,9,17,10,5,-22,-23,-30,-16,-16,-23,-36,-32,-33,-28,-22,-43,-5,-32,-20,-41},
{-74,-35,-18,-18,-11,15,4,-17,-12,17,14,17,17,38,23,11,10,17,23,15,20,45,44,13,-8,22,24,27,26,33,26,3,-18,-4,21,24,27,23,9,-11,-19,-3,11,21,23,16,7,-9,-27,-11,4,13,14,4,-5,-17,-53,-34,-21,-11,-28,-14,-24,-43}
};

static int MG_TABLE[6][64];
static int EG_TABLE[6][64];

static void initTables() {
    for (int p = 0; p < 6; ++p)
        for (int s = 0; s < 64; ++s) {
            MG_TABLE[p][s] = MG_VAL[p] + MG_PST[p][s];
            EG_TABLE[p][s] = EG_VAL[p] + EG_PST[p][s];
        }
}

static inline int pieceCp(PieceType pt) {
    static const int v[7] = { 100, 320, 330, 500, 900, 20000, 0 };
    return v[(int)pt];
}

struct Engine {
    vector<TTEntry> tt;
    uint64_t mask = 0;
    Move killers[MAX_PLY][2];
    int  history[2][64][64];
    Move pvTable[MAX_PLY][MAX_PLY];
    int  pvLen[MAX_PLY];

    uint64_t nodes = 0;
    bool stop = false;
    chrono::steady_clock::time_point start;
    int64_t softMs = 0, hardMs = 0;
    int maxDepth = MAX_PLY;
    bool useTime = false;
    Move rootBest = Move::NO_MOVE;

    Engine() { setHash(64); clearAll(); }

    void setHash(int mb) {
        size_t bytes = (size_t)mb * 1024 * 1024;
        size_t n = bytes / sizeof(TTEntry);
        size_t pow = 1;
        while (pow * 2 <= n) pow *= 2;
        if (pow < 1024) pow = 1024;
        tt.assign(pow, TTEntry{});
        mask = pow - 1;
    }
    void clearAll() {
        fill(tt.begin(), tt.end(), TTEntry{});
        memset(history, 0, sizeof(history));
        for (int i = 0; i < MAX_PLY; ++i) killers[i][0] = killers[i][1] = Move::NO_MOVE;
    }

    static inline int toTT(int s, int ply)   { if (s >= MATE_IN) return s + ply; if (s <= -MATE_IN) return s - ply; return s; }
    static inline int fromTT(int s, int ply) { if (s >= MATE_IN) return s - ply; if (s <= -MATE_IN) return s + ply; return s; }

    static int evaluate(const Board& b) {
        if (g_net.loaded) return nnueEval(b);
        int mg[2] = {0,0}, eg[2] = {0,0}, phase = 0;
        for (int pt = 0; pt < 6; ++pt) {
            for (int c = 0; c < 2; ++c) {
                Bitboard bb = b.pieces((PieceType)(PieceType::underlying)pt, (Color)(Color::underlying)c);
                while (!bb.empty()) {
                    int sq  = bb.pop();
                    int idx = c == 0 ? (sq ^ 56) : sq;
                    mg[c]  += MG_TABLE[pt][idx];
                    eg[c]  += EG_TABLE[pt][idx];
                    phase  += PHASE_INC[pt];
                }
            }
        }
        int mgS = mg[0] - mg[1];
        int egS = eg[0] - eg[1];
        int mgP = phase > 24 ? 24 : phase;
        int egP = 24 - mgP;
        int sc  = (mgS * mgP + egS * egP) / 24;
        return b.sideToMove() == Color::WHITE ? sc : -sc;
    }

    static inline bool hasNonPawn(const Board& b, Color c) {
        return !(b.pieces(PieceType::KNIGHT, c) | b.pieces(PieceType::BISHOP, c) |
                 b.pieces(PieceType::ROOK,   c) | b.pieces(PieceType::QUEEN,  c)).empty();
    }

    inline bool timeUp() {
        if (!useTime) return false;
        auto ms = chrono::duration_cast<chrono::milliseconds>(chrono::steady_clock::now() - start).count();
        return ms >= hardMs;
    }
    inline int64_t elapsed() {
        return chrono::duration_cast<chrono::milliseconds>(chrono::steady_clock::now() - start).count();
    }

    inline int scoreMove(const Board& b, Move m, Move ttMove, int ply) {
        if (m == ttMove) return 2000000;
        int s = 0;
        bool prom = m.typeOf() == Move::PROMOTION;
        bool ep   = m.typeOf() == Move::ENPASSANT;
        bool cap  = ep || b.at(m.to()) != Piece::NONE;
        if (prom) s += 900000 + pieceCp(m.promotionType());
        if (cap) {
            PieceType vic = ep ? PieceType::PAWN : b.at(m.to()).type();
            PieceType atk = b.at(m.from()).type();
            s += 1000000 + 16 * pieceCp(vic) - pieceCp(atk);
        }
        if (s) return s;
        if (m == killers[ply][0]) return 900000;
        if (m == killers[ply][1]) return 800000;
        int h = history[(int)b.sideToMove()][m.from().index()][m.to().index()];
        return h > 700000 ? 700000 : h;
    }

    int qsearch(Board& b, int alpha, int beta, int ply) {
        if ((nodes & 2047) == 0 && timeUp()) { stop = true; return 0; }
        ++nodes;
        int stand = evaluate(b);
        if (stand >= beta) return stand;
        if (stand > alpha) alpha = stand;

        Movelist caps;
        movegen::legalmoves<movegen::MoveGenType::CAPTURE>(caps, b);
        const int n = caps.size();
        int sc[256];
        for (int i = 0; i < n; ++i) {
            Move m = caps[i];
            bool ep = m.typeOf() == Move::ENPASSANT;
            PieceType vic = ep ? PieceType::PAWN : b.at(m.to()).type();
            PieceType atk = b.at(m.from()).type();
            sc[i] = 16 * pieceCp(vic) - pieceCp(atk);
            if (m.typeOf() == Move::PROMOTION) sc[i] += pieceCp(m.promotionType());
        }
        int best = stand;
        for (int i = 0; i < n; ++i) {
            int bj = i;
            for (int j = i + 1; j < n; ++j) if (sc[j] > sc[bj]) bj = j;
            if (bj != i) { swap(caps[bj], caps[i]); swap(sc[bj], sc[i]); }
            Move m = caps[i];
            PieceType vic = (m.typeOf() == Move::ENPASSANT) ? PieceType::PAWN : b.at(m.to()).type();
            if (stand + pieceCp(vic) + 200 < alpha && m.typeOf() != Move::PROMOTION) continue;
            b.makeMove(m);
            int s = -qsearch(b, -beta, -alpha, ply + 1);
            b.unmakeMove(m);
            if (stop) return 0;
            if (s > best) {
                best = s;
                if (s > alpha) alpha = s;
                if (alpha >= beta) break;
            }
        }
        return best;
    }

    int search(Board& b, int depth, int ply, int alpha, int beta, bool doNull) {
        if ((nodes & 2047) == 0 && timeUp()) { stop = true; return 0; }
        pvLen[ply] = 0;
        bool root   = ply == 0;
        bool pvNode = beta - alpha > 1;

        if (!root) {
            if (b.isRepetition(1) || b.isHalfMoveDraw() || b.isInsufficientMaterial()) return 0;
            alpha = max(alpha, -MATE + ply);
            beta  = min(beta,   MATE - ply - 1);
            if (alpha >= beta) return alpha;
        }

        bool inCheck = b.inCheck();
        if (inCheck) ++depth;
        if (depth <= 0) return qsearch(b, alpha, beta, ply);

        ++nodes;
        const uint64_t key = b.hash();
        TTEntry& e = tt[key & mask];
        Move ttMove = Move::NO_MOVE;
        if (e.key == key) {
            ttMove = e.move;
            if (!pvNode && e.depth >= depth) {
                int s = fromTT(e.score, ply);
                if (e.flag == TT_EXACT) return s;
                if (e.flag == TT_LOWER && s >= beta)  return s;
                if (e.flag == TT_UPPER && s <= alpha) return s;
            }
        }

        if (doNull && !pvNode && !inCheck && depth >= 3 && hasNonPawn(b, b.sideToMove())) {
            int R = 2 + depth / 6;
            b.makeNullMove();
            int s = -search(b, depth - 1 - R, ply + 1, -beta, -beta + 1, false);
            b.unmakeNullMove();
            if (stop) return 0;
            if (s >= beta) return s >= MATE_IN ? beta : s;
        }

        Movelist moves;
        movegen::legalmoves(moves, b);
        if (moves.empty()) return inCheck ? -MATE + ply : 0;

        const int n = moves.size();
        int sc[256];
        for (int i = 0; i < n; ++i) sc[i] = scoreMove(b, moves[i], ttMove, ply);

        int bestScore = -INF;
        Move bestMove = moves[0];
        uint8_t flag = TT_UPPER;
        int moveCount = 0;

        for (int i = 0; i < n; ++i) {
            int bj = i;
            for (int j = i + 1; j < n; ++j) if (sc[j] > sc[bj]) bj = j;
            if (bj != i) { swap(moves[bj], moves[i]); swap(sc[bj], sc[i]); }

            Move m = moves[i];
            bool cap  = (m.typeOf() == Move::ENPASSANT) || (b.at(m.to()) != Piece::NONE);
            bool prom = m.typeOf() == Move::PROMOTION;
            ++moveCount;

            b.makeMove(m);
            bool givesCheck = b.inCheck();
            int s;
            if (moveCount == 1) {
                s = -search(b, depth - 1, ply + 1, -beta, -alpha, true);
            } else {
                int red = 0;
                if (depth >= 3 && moveCount >= 4 && !cap && !prom && !inCheck && !givesCheck) {
                    red = 1 + (moveCount >= 8 ? 1 : 0) + (depth >= 6 ? 1 : 0);
                    if (red >= depth) red = depth - 1;
                }
                s = -search(b, depth - 1 - red, ply + 1, -alpha - 1, -alpha, true);
                if (s > alpha && red > 0)
                    s = -search(b, depth - 1, ply + 1, -alpha - 1, -alpha, true);
                if (s > alpha && s < beta)
                    s = -search(b, depth - 1, ply + 1, -beta, -alpha, true);
            }
            b.unmakeMove(m);
            if (stop) return 0;

            if (s > bestScore) {
                bestScore = s;
                bestMove  = m;
                if (s > alpha) {
                    alpha = s;
                    flag  = TT_EXACT;
                    pvTable[ply][0] = m;
                    for (int k = 0; k < pvLen[ply + 1]; ++k) pvTable[ply][k + 1] = pvTable[ply + 1][k];
                    pvLen[ply] = pvLen[ply + 1] + 1;
                    if (root) rootBest = m;
                    if (alpha >= beta) {
                        flag = TT_LOWER;
                        if (!cap && !prom) {
                            if (!(m == killers[ply][0])) { killers[ply][1] = killers[ply][0]; killers[ply][0] = m; }
                            int& h = history[(int)b.sideToMove()][m.from().index()][m.to().index()];
                            h += depth * depth;
                            if (h > (1 << 28)) for (int a=0;a<2;++a) for (int f=0;f<64;++f) for (int t=0;t<64;++t) history[a][f][t] >>= 1;
                        }
                        break;
                    }
                }
            }
        }

        e.key   = key;
        e.score = (int16_t)toTT(bestScore, ply);
        e.move  = bestMove;
        e.depth = (uint8_t)depth;
        e.flag  = flag;
        return bestScore;
    }

    Move think(Board& b) {
        stop = false;
        nodes = 0;
        rootBest = Move::NO_MOVE;
        for (int i = 0; i < MAX_PLY; ++i) killers[i][0] = killers[i][1] = Move::NO_MOVE;
        start = chrono::steady_clock::now();

        Movelist root;
        movegen::legalmoves(root, b);
        if (root.empty()) return Move::NO_MOVE;
        rootBest = root[0];

        int score = 0;
        for (int depth = 1; depth <= maxDepth; ++depth) {
            int alpha = -INF, beta = INF, window = 40, s;
            if (depth >= 4) { alpha = score - window; beta = score + window; }
            while (true) {
                s = search(b, depth, 0, alpha, beta, true);
                if (stop) break;
                if (s <= alpha)      { alpha = max(-INF, alpha - window); window *= 2; }
                else if (s >= beta)  { beta  = min( INF, beta  + window); window *= 2; }
                else break;
            }
            if (stop) break;
            score = s;

            int64_t ms = elapsed();
            uint64_t nps = ms > 0 ? (nodes * 1000 / ms) : nodes;
            cout << "info depth " << depth;
            if (abs(score) >= MATE_IN) {
                int mate = (score > 0 ? (MATE - score + 1) : -(MATE + score)) / 2;
                cout << " score mate " << mate;
            } else cout << " score cp " << score;
            cout << " nodes " << nodes << " nps " << nps << " time " << ms << " pv";
            for (int k = 0; k < pvLen[0]; ++k) cout << " " << uci::moveToUci(pvTable[0][k]);
            cout << "\n" << flush;

            if (abs(score) >= MATE_IN) break;
            if (useTime && elapsed() >= softMs) break;
        }
        return rootBest;
    }
};

static Engine eng;
static Board  board;

static void parsePosition(istringstream& is) {
    string tok; is >> tok;
    string fen;
    if (tok == "startpos") {
        fen = constants::STARTPOS;
        is >> tok;
    } else if (tok == "fen") {
        fen.clear();
        while (is >> tok && tok != "moves") { fen += tok; fen += ' '; }
    }
    board.setFen(fen);
    if (tok == "moves") {
        string mv;
        while (is >> mv) board.makeMove(uci::uciToMove(board, mv));
    }
}

static void parseGo(istringstream& is) {
    int64_t wtime = -1, btime = -1, winc = 0, binc = 0, movetime = -1;
    int movestogo = 0, depth = MAX_PLY;
    string tok;
    while (is >> tok) {
        if      (tok == "wtime")     is >> wtime;
        else if (tok == "btime")     is >> btime;
        else if (tok == "winc")      is >> winc;
        else if (tok == "binc")      is >> binc;
        else if (tok == "movestogo") is >> movestogo;
        else if (tok == "movetime")  is >> movetime;
        else if (tok == "depth")     is >> depth;
        else if (tok == "infinite")  { depth = MAX_PLY; }
    }
    eng.maxDepth = min(depth, (int)MAX_PLY);
    const int64_t overhead = 30;

    if (movetime > 0) {
        eng.useTime = true;
        eng.hardMs  = max<int64_t>(1, movetime - overhead);
        eng.softMs  = eng.hardMs;
    } else if (wtime >= 0 || btime >= 0) {
        bool white = board.sideToMove() == Color::WHITE;
        int64_t t = white ? wtime : btime;
        int64_t inc = white ? winc : binc;
        if (t < 0) t = 1000;
        int mtg = movestogo > 0 ? movestogo : 30;
        int64_t alloc = t / mtg + inc * 3 / 4;
        alloc = min(alloc, t - overhead);
        if (alloc < 1) alloc = 1;
        eng.useTime = true;
        eng.softMs  = (int64_t)(alloc * 0.6);
        eng.hardMs  = min<int64_t>(t - overhead, (int64_t)(alloc * 2.5));
        if (eng.hardMs < 1) eng.hardMs = 1;
        if (eng.softMs < 1) eng.softMs = 1;
    } else {
        eng.useTime = false;
    }

    Move best = eng.think(board);
    if (best == Move::NO_MOVE) cout << "bestmove 0000\n" << flush;
    else cout << "bestmove " << uci::moveToUci(best) << "\n" << flush;
}

static string exeDir(const char* argv0) {
    string p(argv0);
    size_t k = p.find_last_of("/\\");
    return k == string::npos ? string(".") : p.substr(0, k);
}

int main(int argc, char** argv) {
    ios::sync_with_stdio(false);
    initTables();
    bool netOk = g_net.load("net.bin");
    if (!netOk && argc > 0) netOk = g_net.load((exeDir(argv[0]) + "/net.bin").c_str());
    if (netOk) fprintf(stderr, "info string NNUE net.bin loaded (H=%d)\n", g_net.H);
    else fprintf(stderr, "info string no net.bin, using PeSTO eval\n");
    board.setFen(constants::STARTPOS);

    string line;
    while (getline(cin, line)) {
        istringstream is(line);
        string cmd; is >> cmd;
        if (cmd == "uci") {
            cout << "id name " << ENGINE_NAME << "\n";
            cout << "id author " << ENGINE_AUTH << "\n";
            cout << "option name Hash type spin default 64 min 1 max 4096\n";
            cout << "option name Move Overhead type spin default 30 min 0 max 1000\n";
            cout << "uciok\n" << flush;
        } else if (cmd == "isready") {
            cout << "readyok\n" << flush;
        } else if (cmd == "setoption") {
            string t, name; is >> t;
            string key; is >> key;
            string rest; getline(is, rest);
            if (key == "Hash") {
                int v = 64; istringstream r(rest); string w;
                while (r >> w) if (w == "value") { r >> v; }
                eng.setHash(v);
            }
        } else if (cmd == "ucinewgame") {
            eng.clearAll();
            board.setFen(constants::STARTPOS);
        } else if (cmd == "position") {
            parsePosition(is);
        } else if (cmd == "go") {
            parseGo(is);
        } else if (cmd == "quit") {
            break;
        }
    }
    return 0;
}

// DeepChess web front end: board, rules, clocks and a UCI bridge to the WebAssembly engine.

import { Chessboard, COLOR, INPUT_EVENT_TYPE, BORDER_TYPE } from "../vendor/cm-chessboard/src/Chessboard.js";
import { Markers, MARKER_TYPE } from "../vendor/cm-chessboard/src/extensions/markers/Markers.js";
import { Arrows, ARROW_TYPE } from "../vendor/cm-chessboard/src/extensions/arrows/Arrows.js";
import { PromotionDialog, PROMOTION_DIALOG_RESULT_TYPE } from "../vendor/cm-chessboard/src/extensions/promotion-dialog/PromotionDialog.js";
import { Chess } from "../vendor/chess.js/chess.js";

// ---------------------------------------------------------------- engine bridge

// Runs one search at a time in a web worker and hands back the best move.
class Engine {
  constructor(url) {
    this.url = url;
    this.queue = [];
    this.job = null;
    this.onStatus = null;
    this.start();
  }

  start() {
    this.ready = false;
    this.worker = new Worker(this.url);
    this.worker.onmessage = (e) => this.onLine(e.data);
    this.worker.onerror = () => { if (this.onStatus) this.onStatus("error"); };
  }

  // Kill a running search (used by undo, new game, and when the player moves during analysis).
  restart() {
    this.worker.terminate();
    if (this.job) { this.job.resolve(null); this.job = null; }
    for (const j of this.queue) j.resolve(null);
    this.queue = [];
    this.start();
  }

  get busy() { return this.job !== null; }

  onLine(line) {
    if (this.onRaw && line !== "__ready__") this.onRaw(line);
    if (line === "__ready__") {
      this.ready = true;
      if (this.onStatus) this.onStatus("ready");
      this.next();
      return;
    }
    if (!this.job) return;
    if (line.startsWith("info depth")) {
      const info = parseInfo(line);
      if (info && this.job.onInfo) this.job.onInfo(info);
    } else if (line.startsWith("bestmove")) {
      const job = this.job;
      this.job = null;
      job.resolve(line.split(/\s+/)[1] || null);
      this.next();
    }
  }

  // position: full "position ..." command, go: full "go ..." command.
  search(position, go, onInfo) {
    return new Promise((resolve) => {
      this.queue.push({ position, go, onInfo, resolve });
      this.next();
    });
  }

  next() {
    if (!this.ready || this.job || this.queue.length === 0) return;
    this.job = this.queue.shift();
    this.worker.postMessage(this.job.position);
    this.worker.postMessage(this.job.go);
  }
}

// "info depth 9 score cp 31 nodes 123 nps 456 time 7 pv e2e4 e7e5" -> object
function parseInfo(line) {
  const t = line.trim().split(/\s+/);
  const info = { pv: [] };
  for (let i = 1; i < t.length; i++) {
    if (t[i] === "depth") info.depth = +t[++i];
    else if (t[i] === "nodes") info.nodes = +t[++i];
    else if (t[i] === "nps") info.nps = +t[++i];
    else if (t[i] === "time") info.time = +t[++i];
    else if (t[i] === "score") { info.kind = t[++i]; info.score = +t[++i]; }
    else if (t[i] === "pv") { info.pv = t.slice(i + 1); break; }
  }
  return info.depth ? info : null;
}

// ---------------------------------------------------------------- settings

// Level -> how the engine searches. "random" is the chance of a random legal move.
const LEVELS = {
  1: { depth: 1, random: 0.35 },
  2: { depth: 2, random: 0.12 },
  3: { depth: 4, random: 0 },
  4: { depth: 7, random: 0 },
  5: { depth: 0, random: 0 }   // full strength: clock based, or 2 s a move when untimed
};

const $ = (id) => document.getElementById(id);

function loadSettings() {
  try { return JSON.parse(localStorage.getItem("deepchess-settings")) || {}; }
  catch (e) { return {}; }
}
function saveSettings(s) {
  try { localStorage.setItem("deepchess-settings", JSON.stringify(s)); } catch (e) { /* storage may be blocked */ }
}

// ---------------------------------------------------------------- state

const game = new Chess();
const engine = new Engine("engine/engine-worker.js");
let board = null;

const state = {
  user: "w",           // side the player controls
  level: 3,
  baseMs: 5 * 60000,
  incMs: 0,
  timed: true,
  clocks: { w: 0, b: 0 },
  clockStarted: false,
  lastTick: 0,
  over: false,
  result: "*",
  gen: 0,              // bumps on new game and undo, so stale engine answers are ignored
  analysis: false,
  lastEval: null,      // { cp } or { mate } from White's point of view
  startFen: "",        // position the game started from
  mode: "play",        // "play" against the engine, or "puzzle"
  puzzle: null,        // { n, id, total } while a mate puzzle is on the board
  solved: 0            // puzzles solved in this browser
};

// ---------------------------------------------------------------- board

function createBoard() {
  board = new Chessboard($("board"), {
    position: game.fen(),
    orientation: COLOR.white,
    assetsUrl: "vendor/cm-chessboard/assets/",
    style: {
      cssClass: "default",
      borderType: BORDER_TYPE.none,
      pieces: { file: "pieces/standard.svg" },
      animationDuration: 220
    },
    extensions: [
      { class: Markers, props: { autoMarkers: MARKER_TYPE.frame } },
      { class: Arrows },
      { class: PromotionDialog }
    ]
  });
  board.enableMoveInput(onInput);
}

function userColor() { return state.user === "w" ? COLOR.white : COLOR.black; }
function isUserTurn() { return !state.over && game.turn() === state.user; }

function onInput(event) {
  switch (event.type) {
    case INPUT_EVENT_TYPE.moveInputStarted: {
      if (!isUserTurn()) return false;
      const piece = game.get(event.squareFrom);
      if (!piece || piece.color !== state.user) return false;
      board.addLegalMovesMarkers(game.moves({ square: event.squareFrom, verbose: true }));
      return true;
    }
    case INPUT_EVENT_TYPE.validateMoveInput: {
      const legal = game.moves({ square: event.squareFrom, verbose: true })
        .filter((m) => m.to === event.squareTo);
      if (legal.length === 0) return false;
      if (legal[0].promotion) {
        board.showPromotionDialog(event.squareTo, userColor(), (res) => {
          if (res && res.type === PROMOTION_DIALOG_RESULT_TYPE.pieceSelected) {
            playUserMove({ from: event.squareFrom, to: event.squareTo, promotion: res.piece.charAt(1) });
          } else {
            board.setPosition(game.fen(), true);
          }
        });
        return true;
      }
      // Let the board finish its own animation, then sync (castling and en passant move two pieces).
      board.state.moveInputProcess.then(() => playUserMove({ from: event.squareFrom, to: event.squareTo }));
      return true;
    }
    case INPUT_EVENT_TYPE.moveInputCanceled:
    case INPUT_EVENT_TYPE.moveInputFinished:
      board.removeLegalMovesMarkers();
      return;
  }
}

function playUserMove(m) {
  if (!isUserTurn()) return;
  let move;
  try { move = game.move(m); } catch (e) { move = null; }
  if (!move) { board.setPosition(game.fen(), true); return; }
  if (engine.busy) engine.restart();        // stop a running analysis or hint at once
  pushLog("You played " + move.san, "me");
  afterMove(move);
  if (state.mode === "puzzle") puzzleStep();
  else if (!state.over) engineMove();
}

function afterMove(move) {
  const mover = move.color;
  if (state.timed) {
    if (state.clockStarted) state.clocks[mover] += state.incMs;
    state.clockStarted = true;
    state.lastTick = performance.now();
  }
  board.setPosition(game.fen(), true);
  board.removeArrows();
  drawLastMove(move);
  renderMoves();
  checkGameOver();
  renderClocks();
  renderStatus();
}

function drawLastMove(move) {
  board.removeMarkers(MARKER_TYPE.square);
  board.removeMarkers(MARKER_TYPE.circleDanger);
  if (move) {
    board.addMarker(MARKER_TYPE.square, move.from);
    board.addMarker(MARKER_TYPE.square, move.to);
  }
  if (game.inCheck()) {
    const k = findKing(game.turn());
    if (k) board.addMarker(MARKER_TYPE.circleDanger, k);
  }
}

function findKing(color) {
  for (const row of game.board()) for (const sq of row) {
    if (sq && sq.type === "k" && sq.color === color) return sq.square;
  }
  return null;
}

// ---------------------------------------------------------------- engine moves

function positionCommand() {
  const moves = game.history({ verbose: true }).map((m) => m.lan);
  return "position fen " + state.startFen + (moves.length ? " moves " + moves.join(" ") : "");
}

function goCommand() {
  const lv = LEVELS[state.level];
  if (lv.depth > 0) return "go depth " + lv.depth;
  if (!state.timed) return "go movetime 2000";
  const margin = 150;                                     // worker round trip and page overhead
  const w = Math.max(50, Math.floor(state.clocks.w - margin));
  const b = Math.max(50, Math.floor(state.clocks.b - margin));
  return `go wtime ${w} btime ${b} winc ${state.incMs} binc ${state.incMs}`;
}

async function engineMove() {
  if (state.over || game.turn() === state.user) return;
  const gen = state.gen;
  renderStatus();
  const lv = LEVELS[state.level];
  let uci = null;
  if (lv.random > 0 && Math.random() < lv.random) {
    const all = game.moves({ verbose: true });
    await sleep(350 + Math.random() * 400);               // pause so the reply does not look instant
    const r = all[Math.floor(Math.random() * all.length)];
    uci = r ? r.lan : null;
  } else {
    const stm = game.turn();
    const fen = game.fen();
    uci = await engine.search(positionCommand(), goCommand(), (info) => {
      if (gen === state.gen) showInfo(info, stm, fen);
    });
  }
  if (gen !== state.gen || state.over || !uci || uci === "(none)") return;
  let move = null;
  try { move = game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch (e) { move = null; }
  if (!move) return;
  afterMove(move);
  if (state.analysis && !state.over) analyse();
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// ---------------------------------------------------------------- mate puzzles

const puzzleCache = {};

async function startPuzzle() {
  const n = +$("puzzleSel").value;
  state.gen++;
  if (engine.busy) engine.restart();
  if (!puzzleCache[n]) {
    $("status").textContent = "Loading puzzles...";
    try { puzzleCache[n] = Object.entries(await (await fetch("puzzles/mate_in_" + n + ".json")).json()); }
    catch (e) { $("status").textContent = "Could not load the puzzle file."; return; }
  }
  const list = puzzleCache[n];
  const id = Math.floor(Math.random() * list.length);
  const fen = normaliseFen(list[id][0]);

  state.mode = "puzzle";
  state.puzzle = { n, id: id + 1, total: list.length, solution: list[id][1] };
  state.timed = false;
  state.clocks = { w: 0, b: 0 };
  state.clockStarted = false;
  state.over = false;
  state.result = "*";
  state.lastEval = null;
  game.load(fen);
  state.startFen = fen;
  state.user = game.turn();
  engine.worker.postMessage("ucinewgame");
  pushLog("New game", "me");
  board.setOrientation(userColor());
  board.setPosition(fen, false);
  board.removeArrows();
  drawLastMove(null);
  for (const k of ["infDepth", "infEval", "infNps", "infPv"]) $(k).textContent = "-";
  renderMoves();
  renderClocks();
  renderEvalBar();
  renderStatus();
  if (state.analysis) analyse();
}

// Puzzle files sometimes give move number 0 or drop the counters; chess.js wants them valid.
function normaliseFen(fen) {
  const f = fen.trim().split(/\s+/);
  while (f.length < 6) f.push(f.length === 4 ? "0" : "1");
  if (!(+f[5] > 0)) f[5] = "1";
  return f.join(" ");
}

// Moves the player still has to deliver mate (the player always moves first).
function puzzleMovesLeft() {
  return state.puzzle.n - Math.ceil(game.history().length / 2);
}

// Called after each player move in a puzzle: check the move, then let the engine defend.
async function puzzleStep() {
  if (state.over) return;                                   // mate was delivered
  const gen = state.gen;
  const left = puzzleMovesLeft();
  if (left <= 0 || game.isGameOver()) { puzzleWrong(gen); return; }
  const stm = game.turn();
  const fen = game.fen();
  let last = null;
  const best = await engine.search(positionCommand(), "go depth " + (2 * left + 2), (info) => {
    last = info;
    if (gen === state.gen) showInfo(info, stm, fen);
  });
  if (gen !== state.gen || !best) return;
  // The defender must be getting mated within the moves that remain.
  const forced = last && last.kind === "mate" && last.score < 0 && -last.score <= left;
  if (!forced) { puzzleWrong(gen); return; }
  let move = null;
  try { move = game.move({ from: best.slice(0, 2), to: best.slice(2, 4), promotion: best[4] }); } catch (e) { move = null; }
  if (!move) return;
  afterMove(move);
  if (state.analysis) analyse();
}

function puzzleWrong(gen) {
  const el = $("status");
  el.classList.remove("win");
  el.classList.add("loss");
  el.textContent = "That move does not force mate in time. Try again.";
  setTimeout(() => {
    if (gen !== state.gen || state.mode !== "puzzle") return;
    game.undo();
    afterUndo();
  }, 1300);
}

// Analysis and hints: search the current position for the player and draw the best move.
async function analyse(ms = 1200) {
  if (state.over || !isUserTurn() || engine.busy) return;
  const gen = state.gen;
  const ply = game.history().length;
  const stm = game.turn();
  const fen = game.fen();
  const best = await engine.search(positionCommand(), "go movetime " + ms, (info) => {
    if (gen === state.gen && ply === game.history().length) {
      showInfo(info, stm, fen);
      drawBestArrow(info.pv[0]);
    }
  });
  if (gen === state.gen && ply === game.history().length && best) drawBestArrow(best);
}

function drawBestArrow(uci) {
  if (!uci || uci.length < 4) return;
  board.removeArrows();
  board.addArrow(ARROW_TYPE.info, uci.slice(0, 2), uci.slice(2, 4));
}

// ---------------------------------------------------------------- display

function showInfo(info, stm, fen) {
  const sign = stm === "w" ? 1 : -1;
  let text;
  if (info.kind === "mate") {
    const m = info.score * sign;
    text = (m > 0 ? "#" : "#-") + Math.abs(info.score);
    state.lastEval = { mate: m };
  } else {
    const cp = info.score * sign;
    text = (cp > 0 ? "+" : "") + (cp / 100).toFixed(2);
    state.lastEval = { cp };
  }
  $("infDepth").textContent = info.depth;
  $("infEval").textContent = text;
  $("infNps").textContent = info.nps && info.time >= 50 ? (info.nps / 1e6).toFixed(2) + " M nodes/s" : "-";
  $("infPv").textContent = pvToSan(fen, info.pv.slice(0, 10)) || "-";
  renderEvalBar();
}

function pvToSan(fen, pv) {
  const tmp = new Chess(fen);
  const parts = [];
  for (const u of pv) {
    let mv = null;
    try { mv = tmp.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch (e) { break; }
    if (!mv) break;
    const num = tmp.moveNumber();
    if (mv.color === "w") parts.push(num + ". " + mv.san);
    else parts.push((parts.length === 0 ? (num - 1) + "... " : "") + mv.san);
  }
  return parts.join(" ");
}

function renderEvalBar() {
  $("evalbar").classList.toggle("hidden", !state.analysis);
  const e = state.lastEval;
  let share = 0.5, label = "0.00";
  if (e && e.mate !== undefined) { share = e.mate > 0 ? 1 : 0; label = "M" + Math.abs(e.mate); }
  else if (e) { share = 1 / (1 + Math.exp(-e.cp / 250)); label = (e.cp > 0 ? "+" : "") + (e.cp / 100).toFixed(2); }
  $("evalfill").style.width = (share * 100).toFixed(1) + "%";
  const txt = $("evaltext");
  txt.textContent = label;
  txt.classList.toggle("white-side", share >= 0.5);   // print the number on the side that is ahead
}

function renderMoves() {
  const body = $("moveList");
  const hist = game.history({ verbose: true });
  body.innerHTML = "";
  if (hist.length === 0) {
    body.innerHTML = '<tr class="empty"><td>No moves yet</td></tr>';
    return;
  }
  const firstNo = new Chess(state.startFen).moveNumber();
  const blackFirst = hist[0].color === "b";
  const cells = blackFirst ? [null, ...hist] : hist.slice();   // pad so White and Black stay in columns
  for (let i = 0; i < cells.length; i += 2) {
    const tr = document.createElement("tr");
    const n = document.createElement("td");
    n.className = "n";
    n.textContent = (firstNo + i / 2) + ".";
    tr.appendChild(n);
    for (let j = i; j < i + 2; j++) {
      const td = document.createElement("td");
      const mv = cells[j];
      td.textContent = mv ? mv.san : (j < cells.length ? "..." : "");
      if (mv && mv === hist[hist.length - 1]) td.className = "last";
      tr.appendChild(td);
    }
    body.appendChild(tr);
  }
  const wrap = body.closest(".sheet-body");
  if (wrap) wrap.scrollTop = wrap.scrollHeight;
}

function fmtClock(ms) {
  if (!state.timed) return "--:--";
  ms = Math.max(0, ms);
  const s = Math.floor(ms / 1000);
  const mm = Math.floor(s / 60), ss = s % 60;
  if (ms < 10000) return `0:${String(ss).padStart(2, "0")}.${Math.floor((ms % 1000) / 100)}`;
  return `${mm}:${String(ss).padStart(2, "0")}`;
}

function renderClocks() {
  const engName = state.mode === "puzzle" ? "DeepChess" : "DeepChess, level " + state.level;
  for (const c of ["w", "b"]) {
    const up = c.toUpperCase();
    const face = $("face" + up);
    $("name" + up).textContent = c === state.user ? "You" : engName;
    $("clock" + up).textContent = fmtClock(state.clocks[c]);
    const running = !state.over && game.turn() === c && (!state.timed || state.clockStarted);
    face.classList.toggle("running", running);
    face.classList.toggle("mine", c === state.user);
    face.classList.toggle("low", state.timed && state.clocks[c] < 10000);
  }
}

function renderStatus() {
  const el = $("status");
  el.classList.remove("win", "loss");
  if (!engine.ready && !state.over) { el.textContent = "Loading engine..."; return; }
  if (state.over) {
    el.textContent = state.message;
    if (state.outcome === "win") el.classList.add("win");
    if (state.outcome === "loss") el.classList.add("loss");
    return;
  }
  if (state.mode === "puzzle") {
    const side = state.user === "w" ? "White" : "Black";
    const left = puzzleMovesLeft();
    el.textContent = isUserTurn()
      ? "Puzzle " + state.puzzle.id + ": " + side + " to play and mate in " + left + "."
      : "DeepChess is defending...";
    return;
  }
  if (isUserTurn()) el.textContent = game.inCheck() ? "Check! Your move." : "Your move.";
  else el.textContent = "DeepChess is thinking...";
}

// ---------------------------------------------------------------- game end

function finish(result, message, outcome) {
  state.over = true;
  state.result = result;
  state.message = message;
  state.outcome = outcome;
  renderStatus();
  renderClocks();
}

function checkGameOver() {
  if (state.mode === "puzzle") {
    if (game.isCheckmate() && game.turn() !== state.user) {
      state.solved++;
      try { localStorage.setItem("deepchess-solved", String(state.solved)); } catch (e) { /* storage may be blocked */ }
      renderStreak();
      finish(state.user === "w" ? "1-0" : "0-1", "Solved! Puzzle " + state.puzzle.id + " of " + state.puzzle.total + " (mate in " + state.puzzle.n + ").", "win");
    }
    return;
  }
  if (game.isCheckmate()) {
    const winner = game.turn() === "w" ? "b" : "w";
    finish(winner === "w" ? "1-0" : "0-1",
      winner === state.user ? "Checkmate. You win!" : "Checkmate. DeepChess wins.",
      winner === state.user ? "win" : "loss");
  } else if (game.isStalemate()) finish("1/2-1/2", "Draw by stalemate.", "draw");
  else if (game.isInsufficientMaterial()) finish("1/2-1/2", "Draw: insufficient material.", "draw");
  else if (game.isThreefoldRepetition()) finish("1/2-1/2", "Draw by threefold repetition.", "draw");
  else if (game.isDrawByFiftyMoves()) finish("1/2-1/2", "Draw by the fifty move rule.", "draw");
}

function tick() {
  if (!state.timed || !state.clockStarted || state.over) return;
  const now = performance.now();
  const side = game.turn();
  state.clocks[side] -= now - state.lastTick;
  state.lastTick = now;
  if (state.clocks[side] <= 0) {
    state.clocks[side] = 0;
    state.gen++;
    if (engine.busy) engine.restart();
    const userFlagged = side === state.user;
    finish(side === "w" ? "0-1" : "1-0",
      userFlagged ? "You ran out of time. DeepChess wins." : "DeepChess ran out of time. You win!",
      userFlagged ? "loss" : "win");
  }
  renderClocks();
}

// ---------------------------------------------------------------- controls

function newGame() {
  state.gen++;
  if (engine.busy) engine.restart();
  state.mode = "play";
  state.puzzle = null;
  const side = currentSide();
  state.user = side === "r" ? (Math.random() < 0.5 ? "w" : "b") : side;
  state.level = +$("levelRange").value;
  const [base, inc] = $("tcSel").value.split("+").map(Number);
  state.timed = base > 0;
  state.baseMs = base * 60000;
  state.incMs = inc * 1000;
  state.clocks = { w: state.baseMs, b: state.baseMs };
  state.clockStarted = false;
  state.over = false;
  state.result = "*";
  state.lastEval = null;
  saveSettings({ side, level: state.level, tc: $("tcSel").value, analysis: state.analysis });

  game.reset();
  state.startFen = game.fen();
  engine.worker.postMessage("ucinewgame");
  pushLog("New game", "me");
  board.setOrientation(userColor());
  board.setPosition(game.fen(), false);
  board.removeArrows();
  drawLastMove(null);
  for (const id of ["infDepth", "infEval", "infNps", "infPv"]) $(id).textContent = "-";
  renderMoves();
  renderClocks();
  renderEvalBar();
  renderStatus();
  if (state.user === "b") engineMove();
  else if (state.analysis) analyse();
}

function undo() {
  if (game.history().length === 0) return;
  if (state.over && state.message && state.message.includes("time")) return;  // no take backs after a flag
  state.gen++;
  if (engine.busy) engine.restart();
  state.over = false;
  state.result = "*";
  game.undo();                                             // engine reply (or the player's own move)
  if (game.turn() !== state.user && game.history().length > 0) game.undo();
  if (state.mode === "puzzle") { afterUndo(); if (state.analysis) analyse(); return; }
  if (game.turn() !== state.user) {                        // the engine moves first in this game
    afterUndo();
    engineMove();
    return;
  }
  afterUndo();
  if (state.analysis) analyse();
}

function afterUndo() {
  const hist = game.history({ verbose: true });
  board.setPosition(game.fen(), true);
  board.removeArrows();
  drawLastMove(hist[hist.length - 1] || null);
  renderMoves();
  renderClocks();
  renderStatus();
  if (state.timed) state.lastTick = performance.now();
}

function resign() {
  if (state.over || game.history().length === 0) return;
  state.gen++;
  if (engine.busy) engine.restart();
  finish(state.user === "w" ? "0-1" : "1-0", "You resigned. DeepChess wins.", "loss");
}

function flip() {
  board.setOrientation(board.getOrientation() === COLOR.white ? COLOR.black : COLOR.white, true);
  renderClocks();
  renderEvalBar();
}

async function copyPgn() {
  const d = new Date();
  const date = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
  const tmp = new Chess();
  tmp.loadPgn(game.pgn());
  tmp.setHeader("Event", "DeepChess web game");
  tmp.setHeader("Site", "https://ss3642.github.io/Deep-Chess/");
  tmp.setHeader("Date", date);
  tmp.setHeader("White", state.user === "w" ? "Player" : "DeepChess level " + state.level);
  tmp.setHeader("Black", state.user === "b" ? "Player" : "DeepChess level " + state.level);
  tmp.setHeader("Result", state.result);
  let pgn = tmp.pgn();
  if (!/(1-0|0-1|1\/2-1\/2|\*)\s*$/.test(pgn)) pgn += " " + state.result;
  const btn = $("pgnBtn");
  try {
    await navigator.clipboard.writeText(pgn);
    btn.textContent = "Copied";
  } catch (e) {
    const ta = document.createElement("textarea");
    ta.value = pgn;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); btn.textContent = "Copied"; } catch (err) { btn.textContent = "Copy failed"; }
    ta.remove();
  }
  setTimeout(() => { btn.textContent = "Copy PGN"; }, 1500);
}

const LEVEL_NAMES = { 1: "Beginner", 2: "Casual", 3: "Club", 4: "Strong", 5: "Full strength" };

function currentSide() {
  const r = document.querySelector("input[name=side]:checked");
  return r ? r.value : "w";
}

function showLevelName() {
  $("levelName").textContent = LEVEL_NAMES[$("levelRange").value];
}

// Left rail tabs: Play or Puzzles.
function showPane(mode) {
  for (const b of document.querySelectorAll(".mode")) b.classList.toggle("active", b.dataset.mode === mode);
  $("panePlay").classList.toggle("hidden", mode !== "play");
  $("panePuzzle").classList.toggle("hidden", mode !== "puzzle");
}

// ---------------------------------------------------------------- live console

const LOG_MAX = 9;
const logLines = [];

function consoleLine(line) {
  let text = null, cls = "";
  if (line.startsWith("info depth")) {
    const i = parseInfo(line);
    if (!i) return;
    const sc = i.kind === "mate" ? "mate " + i.score : "cp " + i.score;
    text = "d" + String(i.depth).padEnd(3) + sc.padEnd(10) + String(i.nodes).padStart(9) + "n  " + i.pv.slice(0, 5).join(" ");
  } else if (line.startsWith("bestmove")) {
    text = line;
    cls = "best";
  } else return;
  pushLog(text, cls);
}

function pushLog(text, cls) {
  logLines.push({ text, cls });
  while (logLines.length > LOG_MAX) logLines.shift();
  const el = $("log");
  el.innerHTML = "";
  logLines.forEach((l, k) => {
    const span = document.createElement("span");
    span.className = "l " + (l.cls || (k === logLines.length - 1 ? "new" : ""));
    span.textContent = l.text;
    el.appendChild(span);
  });
}

function renderStreak() {
  $("streak").textContent = state.solved + " solved";
}

// ---------------------------------------------------------------- start up

function init() {
  const s = loadSettings();
  if (s.side) { const r = document.querySelector('input[name=side][value="' + s.side + '"]'); if (r) r.checked = true; }
  if (s.level) $("levelRange").value = String(s.level);
  showLevelName();
  if (s.tc) $("tcSel").value = s.tc;
  state.analysis = !!s.analysis;
  $("analysisChk").checked = state.analysis;
  try { state.solved = +(localStorage.getItem("deepchess-solved") || 0); } catch (e) { state.solved = 0; }
  renderStreak();

  createBoard();
  engine.onRaw = consoleLine;
  engine.onStatus = (st) => {
    if (st === "ready") pushLog("Engine ready", "me");
    if (st === "error") $("status").textContent = "The engine failed to load in this browser.";
    else renderStatus();
  };

  $("newBtn").onclick = newGame;
  $("undoBtn").onclick = undo;
  $("flipBtn").onclick = flip;
  $("resignBtn").onclick = resign;
  $("hintBtn").onclick = () => analyse(1500);
  $("pgnBtn").onclick = copyPgn;
  $("puzzleBtn").onclick = startPuzzle;
  $("levelRange").oninput = showLevelName;
  for (const b of document.querySelectorAll(".mode")) b.onclick = () => showPane(b.dataset.mode);
  $("analysisChk").onchange = (e) => {
    state.analysis = e.target.checked;
    saveSettings({ side: currentSide(), level: +$("levelRange").value, tc: $("tcSel").value, analysis: state.analysis });
    renderEvalBar();
    if (state.analysis) analyse();
    else board.removeArrows();
  };

  setInterval(tick, 100);
  newGame();
}

init();

// Small hook for automated tests.
window.deepchess = { game, state, engine, get board() { return board; } };

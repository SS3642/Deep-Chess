// Web worker that runs the DeepChess classical engine (compiled to WebAssembly).
// The page sends UCI command strings; every line the engine prints is posted back.

let ready = false;        // becomes true once the WebAssembly module has started
const pending = [];       // commands that arrived before the module was ready

// Emscripten reads this object before it loads engine.js.
self.Module = {
  print: function (line) { postMessage(line); },          // engine stdout, one UCI line at a time
  printErr: function (line) { postMessage("info string " + line); },
  onRuntimeInitialized: function () {
    ready = true;
    postMessage("__ready__");
    while (pending.length) send(pending.shift());          // flush anything queued early
  }
};

function send(cmd) {
  // uci_command runs synchronously; a "go" returns once the search has printed bestmove.
  self.Module.ccall("uci_command", null, ["string"], [cmd]);
}

self.onmessage = function (e) {
  if (ready) send(e.data);
  else pending.push(e.data);
};

importScripts("engine.js");

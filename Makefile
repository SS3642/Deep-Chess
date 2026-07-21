# Build every C++ program into build/   (usage: make, make clean)
CXX      ?= g++
CXXFLAGS ?= -O2 -std=c++17

all: build/mate_solver build/deepchess_classical build/deepchess_nnue

build:
	mkdir -p build

build/mate_solver: week3_mate_solver/mate_solver.cpp third_party/chess.hpp | build
	$(CXX) $(CXXFLAGS) -o $@ $<

build/deepchess_classical: week4_classical_engine/engine.cpp third_party/chess.hpp | build
	$(CXX) $(CXXFLAGS) -o $@ $<

build/deepchess_nnue: final_nnue_engine/engine_nnue.cpp final_nnue_engine/net.bin third_party/chess.hpp | build
	$(CXX) $(CXXFLAGS) -o $@ $<
	cp final_nnue_engine/net.bin build/net.bin

clean:
	rm -rf build

.PHONY: all clean

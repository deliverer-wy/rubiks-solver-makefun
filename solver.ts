// Two-phase (Kociemba) solver.
//
// Phase 1 brings the cube into the subgroup G2 (all orientations solved,
// slice edges in the slice) using coordinates (twist, flip, slice).
// Phase 2 solves inside G2 with the 10 moves that preserve it, using
// coordinates (cornerPerm, edgePerm, slicePerm). Both phases are IDA*
// searches guided by BFS pruning tables (max of two projected tables).
//
// Strategy: first compute a sequential solution (shortest phase 1, then
// shortest phase 2) as a guaranteed fallback, then run a length-optimising
// loop over total lengths (descending) and phase-1/phase-2 splits.
//
// DETERMINISM: the search is budgeted purely by counted search nodes, never
// by the wall clock. The program reads no clock, no randomness and no
// environment state, so two runs on the same input write identical bytes.
// The node budget is the only knob: raise it for shorter solutions at the
// cost of more runtime (the whole 10-cube set must finish well inside 60 s).

import {
  CubieCube, Tables, getTables, MOVES, PHASE2_MOVES, SLICE_SOLVED,
  getTwist, getFlip, getSlice, getCornerPerm, getEdgePerm, getSlicePerm,
  applyMove, applyScramble, faceletToCubie, formatMoves,
  N_SLICE, N_SPERM,
} from "./cube.ts";

export interface SolveStats {
  /** Total search nodes expanded during this solve. */
  nodes: number;
}

export interface SolveOptions {
  /**
   * Total search-node budget for the optimisation loop (step 2).
   * Default 15_000_000. Step 1 (the sequential fallback) is uncapped but
   * counted; it is small for any valid cube.
   */
  nodeBudget?: number;
  /** Per (total, phase-1 depth) split node cap. Default 2_000_000. */
  splitNodeCap?: number;
  /** Optional object filled in with the node count used. */
  stats?: SolveStats;
}

const ALL_MOVES: number[] = [];
for (let m = 0; m < 18; m++) ALL_MOVES.push(m);

function opposite(face: number): number { return (face + 3) % 6; }

class Search {
  private tab: Tables;
  nodes = 0;
  nodeStop = Number.POSITIVE_INFINITY;
  aborted = false;

  constructor(tab: Tables) { this.tab = tab; }

  private tick(): boolean {
    if (++this.nodes > this.nodeStop) { this.aborted = true; return false; }
    return true;
  }

  // ---- Phase 1 ----
  // Enumerate phase-1 solutions of exactly `depth` moves; cb returns true
  // to stop the enumeration (a full solution was completed).
  dfsPhase1(
    twist: number, flip: number, slice: number, depth: number,
    prevFace: number, prevPrevFace: number, path: number[],
    cb: (path: number[]) => boolean,
  ): boolean {
    if (this.aborted) return false;
    if (!this.tick()) return false;
    const tab = this.tab;
    if (tab.pruneTS[twist * N_SLICE + slice] > depth) return false;
    if (tab.pruneFS[flip * N_SLICE + slice] > depth) return false;
    if (depth === 0) {
      if (twist === 0 && flip === 0 && slice === SLICE_SOLVED) return cb(path);
      return false;
    }
    const tBase = twist * 18, fBase = flip * 18, sBase = slice * 18;
    for (const m of ALL_MOVES) {
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (face === prevPrevFace && opposite(face) === prevFace) continue;
      path.push(m);
      const stop = this.dfsPhase1(
        tab.twistMove[tBase + m], tab.flipMove[fBase + m], tab.sliceMove[sBase + m],
        depth - 1, face, prevFace, path, cb,
      );
      path.pop();
      if (stop || this.aborted) return stop;
    }
    return false;
  }

  // ---- Phase 2 ----
  // Search for a phase-2 solution of at most `depth` moves. On success the
  // moves are left in `path` and true is returned.
  dfsPhase2(
    cp: number, ep: number, sp: number, depth: number,
    prevFace: number, prevPrevFace: number, path: number[],
  ): boolean {
    if (this.aborted) return false;
    if (!this.tick()) return false;
    if (cp === 0 && ep === 0 && sp === 0) return true;
    if (depth === 0) return false;
    const tab = this.tab;
    if (tab.pruneCS[cp * N_SPERM + sp] > depth) return false;
    if (tab.pruneES[ep * N_SPERM + sp] > depth) return false;
    const cBase = cp * 18, eBase = ep * 18, sBase = sp * 18;
    for (const m of PHASE2_MOVES) {
      const face = (m / 3) | 0;
      if (face === prevFace) continue;
      if (face === prevPrevFace && opposite(face) === prevFace) continue;
      path.push(m);
      const ok = this.dfsPhase2(
        tab.cornerMove[cBase + m], tab.edgeMove[eBase + m], tab.slicePermMove[sBase + m],
        depth - 1, face, prevFace, path,
      );
      if (ok) return true;
      path.pop();
      if (this.aborted) return false;
    }
    return false;
  }
}

function phase2Coords(cube: CubieCube): [number, number, number] {
  return [getCornerPerm(cube), getEdgePerm(cube), getSlicePerm(cube)];
}

// Merge adjacent same-face moves (can occur at the phase boundary):
// X X2 -> X', X X' -> (nothing), etc. Never lengthens the solution.
function mergeMoves(moves: number[]): number[] {
  const out: number[] = [];
  for (const m of moves) {
    const face = (m / 3) | 0, turns = (m % 3) + 1;
    const last = out.length - 1;
    if (last >= 0 && ((out[last] / 3) | 0) === face) {
      const sum = ((out[last] % 3) + 1 + turns) % 4;
      if (sum === 0) out.pop();
      else out[last] = face * 3 + (sum - 1);
    } else {
      out.push(m);
    }
  }
  return out;
}

export function solveCube(cube: CubieCube, opts: SolveOptions = {}): number[] {
  if (cube.isSolved()) return [];
  const tab = getTables();
  const search = new Search(tab);
  const nodeBudget = opts.nodeBudget ?? 15_000_000;
  const splitNodeCap = opts.splitNodeCap ?? 2_000_000;

  const twist0 = getTwist(cube), flip0 = getFlip(cube), slice0 = getSlice(cube);
  const lb1 = Math.max(
    tab.pruneTS[twist0 * N_SLICE + slice0],
    tab.pruneFS[flip0 * N_SLICE + slice0],
  );

  const scratch = cube.clone();
  const applyPath = (path: number[]): [number, number, number] => {
    scratch.copyFrom(cube);
    for (const m of path) applyMove(scratch, m);
    return phase2Coords(scratch);
  };

  // ---- Step 1: sequential solution (shortest phase 1, then phase 2) ----
  let best: number[] | null = null;
  {
    let p1: number[] | null = null;
    for (let d = lb1; d <= 12 && p1 === null; d++) {
      search.dfsPhase1(twist0, flip0, slice0, d, -1, -1, [], (path) => {
        p1 = [...path];
        return true;
      });
    }
    if (p1 === null) throw new Error("Phase 1 failed (cube may be invalid)");
    const [cp, ep, sp] = applyPath(p1);
    const lb2 = Math.max(tab.pruneCS[cp * N_SPERM + sp], tab.pruneES[ep * N_SPERM + sp]);
    const p2: number[] = [];
    let ok = false;
    for (let d = lb2; d <= 20 && !ok; d++) {
      p2.length = 0;
      ok = search.dfsPhase2(cp, ep, sp, d, -1, -1, p2);
    }
    if (!ok) throw new Error("Phase 2 failed (cube may be invalid)");
    best = [...p1, ...p2];
  }

  // ---- Step 2: try to shorten the solution within the node budget ----
  // Walk total lengths downward from best-1. Each (total, phase-1 depth)
  // split gets a bounded node budget so no single split can eat the whole
  // budget; the first completion at a given total replaces `best`.
  const budgetEnd = search.nodes + nodeBudget;
  const minTotal = 12;
  outer: for (let total = best.length - 1; total >= minTotal; total--) {
    for (let d1 = Math.max(lb1, total - 18); d1 <= Math.min(12, total); d1++) {
      if (search.nodes >= budgetEnd) break outer;
      const limit2 = total - d1;
      let found: number[] | null = null;
      search.aborted = false;
      search.nodeStop = Math.min(search.nodes + splitNodeCap, budgetEnd);
      search.dfsPhase1(twist0, flip0, slice0, d1, -1, -1, [], (path1) => {
        const [cp, ep, sp] = applyPath(path1);
        const lb2 = Math.max(
          tab.pruneCS[cp * N_SPERM + sp],
          tab.pruneES[ep * N_SPERM + sp],
        );
        if (lb2 > limit2) return false; // keep enumerating phase-1 solutions
        const p2: number[] = [];
        if (search.dfsPhase2(cp, ep, sp, limit2, -1, -1, p2)) {
          found = [...path1, ...p2];
          return true;
        }
        return false;
      });
      if (found !== null) { best = found; break; }
    }
  }

  if (opts.stats) opts.stats.nodes = search.nodes;
  return mergeMoves(best);
}

/** Solve a Singmaster scramble string, return the solution as a string. */
export function solveScramble(scramble: string, opts: SolveOptions = {}): string {
  return formatMoves(solveCube(applyScramble(scramble), opts));
}

/** Solve a 54-character facelet string (URFDLB order), return solution string. */
export function solveFacelets(facelets: string, opts: SolveOptions = {}): string {
  return formatMoves(solveCube(faceletToCubie(facelets), opts));
}

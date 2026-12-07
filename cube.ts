// Cubie-level Rubik's Cube model, coordinates and move/pruning tables for a
// two-phase (Kociemba) solver. Pure TypeScript, no dependencies.
//
// Corner order: URF UFL ULB UBR DFR DLF DBL DRB        (0..7)
// Edge order:   UR UF UL UB DR DF DL DB FR FL BL BR    (0..11)
// Faces:        U=0 R=1 F=2 D=3 L=4 B=5
// Move index:   face*3 + (turns-1), turns in {1,2,3}; X = 1, X2 = 2, X' = 3.

export const FACES = "URFDLB";

export class CubieCube {
  cp: Uint8Array; // corner permutation
  co: Uint8Array; // corner orientation (0..2)
  ep: Uint8Array; // edge permutation
  eo: Uint8Array; // edge orientation (0..1)

  constructor() {
    this.cp = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]);
    this.co = new Uint8Array(8);
    this.ep = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    this.eo = new Uint8Array(12);
  }

  clone(): CubieCube {
    const c = new CubieCube();
    c.cp.set(this.cp); c.co.set(this.co);
    c.ep.set(this.ep); c.eo.set(this.eo);
    return c;
  }

  copyFrom(o: CubieCube): void {
    this.cp.set(o.cp); this.co.set(o.co);
    this.ep.set(o.ep); this.eo.set(o.eo);
  }

  isSolved(): boolean {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
}

// The six basic quarter turns as cubie cubes (state reached from solved).
// Tables follow the standard Kociemba definitions.
function moveCube(cp: number[], co: number[], ep: number[], eo: number[]): CubieCube {
  const c = new CubieCube();
  c.cp.set(cp); c.co.set(co); c.ep.set(ep); c.eo.set(eo);
  return c;
}

const Z8 = [0, 0, 0, 0, 0, 0, 0, 0];
const Z12 = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];

const BASE_MOVES: CubieCube[] = [
  // U
  moveCube([3, 0, 1, 2, 4, 5, 6, 7], Z8,
           [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], Z12),
  // R
  moveCube([4, 1, 2, 0, 7, 5, 6, 3], [2, 0, 0, 1, 1, 0, 0, 2],
           [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], Z12),
  // F
  moveCube([1, 5, 2, 3, 0, 4, 6, 7], [1, 2, 0, 0, 2, 1, 0, 0],
           [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0]),
  // D
  moveCube([0, 1, 2, 3, 5, 6, 7, 4], Z8,
           [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], Z12),
  // L
  moveCube([0, 2, 6, 3, 4, 1, 5, 7], [0, 1, 2, 0, 0, 2, 1, 0],
           [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], Z12),
  // B
  moveCube([0, 1, 3, 7, 4, 5, 2, 6], [0, 0, 1, 2, 0, 0, 2, 1],
           [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1]),
];

// out = a followed by b (apply a, then b). out must not alias a or b.
const _tcp = new Uint8Array(8), _tco = new Uint8Array(8);
const _tep = new Uint8Array(12), _teo = new Uint8Array(12);
export function multiply(a: CubieCube, b: CubieCube, out: CubieCube): void {
  for (let i = 0; i < 8; i++) {
    _tcp[i] = a.cp[b.cp[i]];
    _tco[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    _tep[i] = a.ep[b.ep[i]];
    _teo[i] = (a.eo[b.ep[i]] + b.eo[i]) & 1;
  }
  out.cp.set(_tcp); out.co.set(_tco); out.ep.set(_tep); out.eo.set(_teo);
}

// All 18 moves: MOVES[face*3 + (turns-1)].
export const MOVES: CubieCube[] = (() => {
  const arr: CubieCube[] = [];
  for (let f = 0; f < 6; f++) {
    const m1 = BASE_MOVES[f];
    const m2 = new CubieCube(); multiply(m1, m1, m2);
    const m3 = new CubieCube(); multiply(m2, m1, m3);
    arr.push(m1, m2, m3);
  }
  return arr;
})();

export function applyMove(c: CubieCube, move: number): void {
  const tmp = new CubieCube();
  multiply(c, MOVES[move], tmp);
  c.copyFrom(tmp);
}

export function inverseMove(move: number): number {
  const face = (move / 3) | 0, turns = move % 3; // 0,1,2 -> 1,2,3 turns
  return face * 3 + (2 - turns); // 1<->3, 2<->2
}

// ---------- Singmaster parsing / formatting ----------

export function parseMoves(s: string): number[] {
  const out: number[] = [];
  const tokens = s.trim().split(/\s+/).filter((t) => t.length > 0);
  for (const tok of tokens) {
    const face = FACES.indexOf(tok[0].toUpperCase());
    if (face < 0) throw new Error(`Bad move token: ${tok}`);
    let turns = 1;
    if (tok.length > 1) {
      if (tok[1] === "2") turns = 2;
      else if (tok[1] === "'" || tok[1] === "’") turns = 3;
      else throw new Error(`Bad move token: ${tok}`);
    }
    out.push(face * 3 + (turns - 1));
  }
  return out;
}

export function formatMoves(moves: number[]): string {
  return moves
    .map((m) => {
      const face = FACES[(m / 3) | 0];
      const turns = (m % 3) + 1;
      return turns === 1 ? face : turns === 2 ? face + "2" : face + "'";
    })
    .join(" ");
}

export function applyScramble(scramble: string): CubieCube {
  const c = new CubieCube();
  for (const m of parseMoves(scramble)) applyMove(c, m);
  return c;
}

// ---------- Coordinates ----------

export function getTwist(c: CubieCube): number {
  let t = 0;
  for (let i = 0; i < 7; i++) t = 3 * t + c.co[i];
  return t;
}
export function setTwist(c: CubieCube, t: number): void {
  let sum = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = t % 3; sum += c.co[i]; t = (t / 3) | 0; }
  c.co[7] = (3 - (sum % 3)) % 3;
}

export function getFlip(c: CubieCube): number {
  let f = 0;
  for (let i = 0; i < 11; i++) f = 2 * f + c.eo[i];
  return f;
}
export function setFlip(c: CubieCube, f: number): void {
  let sum = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = f & 1; sum += c.eo[i]; f >>= 1; }
  c.eo[11] = sum % 2;
}

// Binomial coefficient, 0 when n < k.
function C(n: number, k: number): number {
  if (n < k) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

// UD-slice coordinate: colex rank of the positions of the 4 slice edges
// (FR, FL, BL, BR = edge indices 8..11). Solved positions {8,9,10,11} -> 494.
export const SLICE_SOLVED = 494;
export function getSlice(c: CubieCube): number {
  const pos: number[] = [];
  for (let j = 0; j < 12; j++) if (c.ep[j] >= 8) pos.push(j);
  return C(pos[0], 1) + C(pos[1], 2) + C(pos[2], 3) + C(pos[3], 4);
}
export function setSlice(c: CubieCube, rank: number): void {
  // Unrank (colex): choose p3 > p2 > p1 > p0.
  const pos = [0, 0, 0, 0];
  let r = rank;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (C(p + 1, k) <= r) p++;
    pos[k - 1] = p;
    r -= C(p, k);
  }
  const isSlicePos = new Array<boolean>(12).fill(false);
  for (const p of pos) isSlicePos[p] = true;
  let sliceEdge = 8, otherEdge = 0;
  for (let j = 0; j < 12; j++) c.ep[j] = isSlicePos[j] ? sliceEdge++ : otherEdge++;
}

// Factorial (Lehmer) rank of a permutation of 0..n-1.
export function permRank(p: ArrayLike<number>, n: number): number {
  let rank = 0;
  for (let i = 0; i < n; i++) {
    let cnt = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) cnt++;
    rank = rank * (n - i) + cnt;
  }
  return rank;
}
export function permUnrank(rank: number, n: number, out: Uint8Array, offset: number): void {
  const avail: number[] = [];
  for (let i = 0; i < n; i++) avail.push(i);
  let r = rank;
  for (let i = 0; i < n; i++) {
    let f = 1;
    for (let k = 2; k <= n - 1 - i; k++) f *= k; // (n-1-i)!
    const idx = (r / f) | 0;
    r -= idx * f;
    out[offset + i] = avail.splice(idx, 1)[0];
  }
}

export function getCornerPerm(c: CubieCube): number { return permRank(c.cp, 8); }
export function setCornerPerm(c: CubieCube, rank: number): void { permUnrank(rank, 8, c.cp, 0); }
export function getEdgePerm(c: CubieCube): number { return permRank(c.ep, 8); } // ep[0..7]
export function setEdgePerm(c: CubieCube, rank: number): void {
  permUnrank(rank, 8, c.ep, 0);
  c.ep[8] = 8; c.ep[9] = 9; c.ep[10] = 10; c.ep[11] = 11;
}
export function getSlicePerm(c: CubieCube): number {
  const s = [c.ep[8] - 8, c.ep[9] - 8, c.ep[10] - 8, c.ep[11] - 8];
  return permRank(s, 4);
}
export function setSlicePerm(c: CubieCube, rank: number): void {
  const tmp = new Uint8Array(4);
  permUnrank(rank, 4, tmp, 0);
  for (let i = 0; i < 4; i++) c.ep[8 + i] = tmp[i] + 8;
  for (let i = 0; i < 8; i++) c.ep[i] = i;
}

// ---------- Facelet string -> cubie (standard Kociemba layout) ----------
// Facelet order: U1..U9, R1..R9, F1..F9, D1..D9, L1..L9, B1..B9 (0..53).

const CORNER_FACELET: number[][] = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
const CORNER_COLOR: string[][] = [
  ["U", "R", "F"], ["U", "F", "L"], ["U", "L", "B"], ["U", "B", "R"],
  ["D", "F", "R"], ["D", "L", "F"], ["D", "B", "L"], ["D", "R", "B"],
];
const EDGE_FACELET: number[][] = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];
const EDGE_COLOR: string[][] = [
  ["U", "R"], ["U", "F"], ["U", "L"], ["U", "B"], ["D", "R"], ["D", "F"],
  ["D", "L"], ["D", "B"], ["F", "R"], ["F", "L"], ["B", "L"], ["B", "R"],
];

export function faceletToCubie(s: string): CubieCube {
  if (s.length !== 54) throw new Error("Facelet string must have 54 characters");
  const c = new CubieCube();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    for (; ori < 3; ori++) {
      const col = s[CORNER_FACELET[i][ori]];
      if (col === "U" || col === "D") break;
    }
    const cols = [
      s[CORNER_FACELET[i][ori]],
      s[CORNER_FACELET[i][(ori + 1) % 3]],
      s[CORNER_FACELET[i][(ori + 2) % 3]],
    ];
    for (let k = 0; k < 8; k++) {
      if (CORNER_COLOR[k][0] === cols[0] && CORNER_COLOR[k][1] === cols[1] && CORNER_COLOR[k][2] === cols[2]) {
        c.cp[i] = k; c.co[i] = ori; break;
      }
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let k = 0; k < 12; k++) {
      if (s[EDGE_FACELET[i][0]] === EDGE_COLOR[k][0] && s[EDGE_FACELET[i][1]] === EDGE_COLOR[k][1]) {
        c.ep[i] = k; c.eo[i] = 0; break;
      }
      if (s[EDGE_FACELET[i][0]] === EDGE_COLOR[k][1] && s[EDGE_FACELET[i][1]] === EDGE_COLOR[k][0]) {
        c.ep[i] = k; c.eo[i] = 1; break;
      }
    }
  }
  return c;
}

// ---------- Move tables and pruning tables (generated once) ----------

export const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495;
export const N_CPERM = 40320, N_EPERM = 40320, N_SPERM = 24;

// Phase-2 legal moves: U/D any turn; R/F/L/B half turns only.
export const PHASE2_MOVES: number[] = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];

export class Tables {
  twistMove = new Uint16Array(N_TWIST * 18);
  flipMove = new Uint16Array(N_FLIP * 18);
  sliceMove = new Uint16Array(N_SLICE * 18);
  cornerMove = new Uint16Array(N_CPERM * 18);
  edgeMove = new Uint16Array(N_EPERM * 18);
  slicePermMove = new Uint8Array(N_SPERM * 18);
  pruneTS = new Uint8Array(N_TWIST * N_SLICE); // (twist, slice)
  pruneFS = new Uint8Array(N_FLIP * N_SLICE);  // (flip, slice)
  pruneCS = new Uint8Array(N_CPERM * N_SPERM); // (cornerPerm, slicePerm)
  pruneES = new Uint8Array(N_EPERM * N_SPERM); // (edgePerm, slicePerm)

  constructor() {
    this.buildMoveTables();
    this.buildPruning();
  }

  private buildMoveTables(): void {
    const c = new CubieCube();
    const tmp = new CubieCube();
    for (let t = 0; t < N_TWIST; t++) {
      c.copyFrom(new CubieCube()); setTwist(c, t);
      for (let m = 0; m < 18; m++) { multiply(c, MOVES[m], tmp); this.twistMove[t * 18 + m] = getTwist(tmp); }
    }
    for (let f = 0; f < N_FLIP; f++) {
      c.copyFrom(new CubieCube()); setFlip(c, f);
      for (let m = 0; m < 18; m++) { multiply(c, MOVES[m], tmp); this.flipMove[f * 18 + m] = getFlip(tmp); }
    }
    for (let s = 0; s < N_SLICE; s++) {
      c.copyFrom(new CubieCube()); setSlice(c, s);
      for (let m = 0; m < 18; m++) { multiply(c, MOVES[m], tmp); this.sliceMove[s * 18 + m] = getSlice(tmp); }
    }
    for (let p = 0; p < N_CPERM; p++) {
      c.copyFrom(new CubieCube()); setCornerPerm(c, p);
      for (let m = 0; m < 18; m++) { multiply(c, MOVES[m], tmp); this.cornerMove[p * 18 + m] = getCornerPerm(tmp); }
    }
    for (let p = 0; p < N_EPERM; p++) {
      c.copyFrom(new CubieCube()); setEdgePerm(c, p);
      for (let m = 0; m < 18; m++) { multiply(c, MOVES[m], tmp); this.edgeMove[p * 18 + m] = getEdgePerm(tmp); }
    }
    for (let p = 0; p < N_SPERM; p++) {
      c.copyFrom(new CubieCube()); setSlicePerm(c, p);
      for (let m = 0; m < 18; m++) { multiply(c, MOVES[m], tmp); this.slicePermMove[p * 18 + m] = getSlicePerm(tmp); }
    }
  }

  // BFS over a projected coordinate pair; moveA/moveB are the flat move
  // tables for the two coordinates, moves the legal move list.
  private bfs(
    table: Uint8Array, sizeA: number, sizeB: number,
    moveA: Uint16Array | Uint8Array, moveB: Uint16Array | Uint8Array,
    moves: number[], startA: number, startB: number,
  ): void {
    table.fill(0xff);
    const queue = new Int32Array(sizeA * sizeB);
    let head = 0, tail = 0;
    const start = startA * sizeB + startB;
    table[start] = 0;
    queue[tail++] = start;
    while (head < tail) {
      const cur = queue[head++];
      const a = (cur / sizeB) | 0, b = cur % sizeB;
      const d = table[cur] + 1;
      const aBase = a * 18, bBase = b * 18;
      for (const m of moves) {
        const nxt = moveA[aBase + m] * sizeB + moveB[bBase + m];
        if (table[nxt] === 0xff) { table[nxt] = d; queue[tail++] = nxt; }
      }
    }
  }

  private buildPruning(): void {
    const all: number[] = [];
    for (let m = 0; m < 18; m++) all.push(m);
    this.bfs(this.pruneTS, N_TWIST, N_SLICE, this.twistMove, this.sliceMove, all, 0, SLICE_SOLVED);
    this.bfs(this.pruneFS, N_FLIP, N_SLICE, this.flipMove, this.sliceMove, all, 0, SLICE_SOLVED);
    this.bfs(this.pruneCS, N_CPERM, N_SPERM, this.cornerMove, this.slicePermMove, PHASE2_MOVES, 0, 0);
    this.bfs(this.pruneES, N_EPERM, N_SPERM, this.edgeMove, this.slicePermMove, PHASE2_MOVES, 0, 0);
  }
}

let _tables: Tables | null = null;
export function getTables(): Tables {
  if (_tables === null) _tables = new Tables();
  return _tables;
}

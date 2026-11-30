// Rubik's Cube solver, written for the make.fun bounty
// "Build the best Rubik's Cube solver, 29 November 2026"
// https://make.fun/bounty/rubiks-cube-solver-01-run-20261129
//
// A single run answers 10 scrambled 3x3 cubes within 60 seconds. The input
// is cube.txt, a 54-letter facelet string in Kociemba order (faces U, R, F,
// D, L, B); the output is a move string that solves it, kept as short as
// possible in the half-turn metric. Scrambles are 16-18 random face turns;
// a solution is scored against par (scramble length minus 2), and a reward
// needs a score strictly above the house two-phase 1.0.0 baseline.
//
// Method: Kociemba two-phase search over a cubie model, deterministic:
// fixed move order, fixed node budgets, no clock, no randomness.
// No dependencies; plain JavaScript syntax inside this .ts file, so Node 22
// type-stripping runs it as-is.
//
// NOTE on the I/O contract: the starter kit (practice set, exact harness
// protocol) could not be downloaded in this session, so main() accepts
// several input shapes (a file with one or ten 54-char lines, or a
// directory of cube files) and writes one move string per line to stdout
// and to solution.txt. See README.md. The solver core itself is verified
// against an independent 3D facelet model in ../dev/verify.mjs.

import * as fs from "node:fs";
import * as path from "node:path";

// ---------------------------------------------------------------------------
// Cubie model
// Corners: URF=0 UFL=1 ULB=2 UBR=3 DFR=4 DLF=5 DBL=6 DRB=7
// Edges:   UR=0 UF=1 UL=2 UB=3 DR=4 DF=5 DL=6 DB=7 FR=8 FL=9 BL=10 BR=11
// A state is { cp:[8], co:[8], ep:[12], eo:[12] }.
// Move tables below are Kociemba's standard ones, EXCEPT two corrections
// verified against an independent 3D facelet model (see ../dev/):
//   - EDGE_FACELET: DF is [28,25] and DB is [34,52] (they were swapped);
//     the corner tables pin the D face's row 0 to the F side.
//   - EO[R] and EO[L] are all zero: under the cubieToFacelet convention
//     (the cubie's primary colour sits on fl[eo]), an R/L quarter turn
//     flips no edge. The remembered Kociemba EO tables for R/L
//     ([..,1,..,1]) put D/U colours on the R/L face, which the 3D model
//     contradicts. All 24 table entries now match the geometry exactly
//     (dev/derive.mjs), and 200 random states cross-check clean
//     (dev/verify.mjs).
// Applying a basic move M:
//   newCp[i] = cp[CP[M][i]];  newCo[i] = (co[CP[M][i]] + CO[M][i]) % 3
//   newEp[i] = ep[EP[M][i]];  newEo[i] = (eo[EP[M][i]] + EO[M][i]) % 2
// ---------------------------------------------------------------------------

export const CP = {
  U: [3, 0, 1, 2, 4, 5, 6, 7],
  R: [4, 1, 2, 0, 7, 5, 6, 3],
  F: [1, 5, 2, 3, 0, 4, 6, 7],
  D: [0, 1, 2, 3, 5, 6, 7, 4],
  L: [0, 2, 6, 3, 4, 1, 5, 7],
  B: [0, 1, 3, 7, 4, 5, 2, 6],
};
export const CO = {
  U: [0, 0, 0, 0, 0, 0, 0, 0],
  R: [2, 0, 0, 1, 1, 0, 0, 2],
  F: [1, 2, 0, 0, 2, 1, 0, 0],
  D: [0, 0, 0, 0, 0, 0, 0, 0],
  L: [0, 1, 2, 0, 0, 2, 1, 0],
  B: [0, 0, 1, 2, 0, 0, 2, 1],
};
export const EP = {
  U: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  R: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  F: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  D: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  L: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  B: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
};
export const EO = {
  U: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  R: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // derived from the 3D model: R flips no edge under the cubieToFacelet convention (primary colour on fl[eo]); the remembered Kociemba table [..,1,..,1] contradicts the geometry (it puts D/U on the R face)
  F: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  D: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  L: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], // likewise all-zero, derived
  B: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
};

export const FACES = ["U", "R", "F", "D", "L", "B"];
// 18 moves in fixed search order: face order U R F D L B, powers 1,2,3.
export const MOVE_NAMES = [];
for (const f of FACES) {
  MOVE_NAMES.push(f, f + "2", f + "'");
}
export const MOVE_FACE = MOVE_NAMES.map((m) => "URFDLB".indexOf(m[0]));
export const MOVE_POWER = MOVE_NAMES.map((m) => (m.length === 1 ? 1 : m[1] === "2" ? 2 : 3));

export function solvedCubie() {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}
export function cloneCubie(c) {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}
export function isSolvedCubie(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// Apply one basic (quarter-turn clockwise) face move, face index 0..5.
export function applyBasic(c, f) {
  const F = FACES[f];
  const cpT = CP[F], coT = CO[F], epT = EP[F], eoT = EO[F];
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = c.cp[cpT[i]];
    co[i] = (c.co[cpT[i]] + coT[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = c.ep[epT[i]];
    eo[i] = (c.eo[epT[i]] + eoT[i]) % 2;
  }
  return { cp, co, ep, eo };
}

// Apply one of the 18 moves (index into MOVE_NAMES).
export function applyMove(c, m) {
  let s = c;
  const p = MOVE_POWER[m];
  for (let k = 0; k < p; k++) s = applyBasic(s, MOVE_FACE[m]);
  return s;
}

export function parseMoveString(str) {
  // "R U R' U2" -> [move indices]
  const out = [];
  const re = /([URFDLB])(2|')?/g;
  let m;
  while ((m = re.exec(str)) !== null) {
    const name = m[1] + (m[2] || "");
    const idx = MOVE_NAMES.indexOf(name);
    if (idx < 0) throw new Error("bad move token: " + name);
    out.push(idx);
  }
  return out;
}
export function movesToString(moves) {
  return moves.map((m) => MOVE_NAMES[m]).join(" ");
}
export function applyMoveString(c, str) {
  let s = c;
  for (const m of parseMoveString(str)) s = applyMove(s, m);
  return s;
}
export function invertMoveString(str) {
  const ms = parseMoveString(str);
  const inv = ms.reverse().map((m) => {
    const p = MOVE_POWER[m];
    // within a face block offsets are 0:(f) 1:(f2) 2:(f'); inverse swaps 0<->2, keeps 1
    return m - p + 1 + (p === 1 ? 2 : p === 2 ? 1 : 0);
  });
  return movesToString(inv);
}

// ---------------------------------------------------------------------------
// Facelet conversion (Kociemba order: U 0-8, R 9-17, F 18-26, D 27-35,
// L 36-44, B 45-53; each facelet holds its face letter U/R/F/D/L/B).
// ---------------------------------------------------------------------------

// cornerFacelet[i] = the three facelet indices of corner position i,
// in the order (U/D facelet, then the other two clockwise).
const CORNER_FACELET = [
  [8, 9, 20],   // URF
  [6, 18, 38],  // UFL
  [0, 36, 47],  // ULB
  [2, 45, 11],  // UBR
  [29, 26, 15], // DFR
  [27, 44, 24], // DLF
  [33, 53, 42], // DBL
  [35, 17, 51], // DRB
];
// edgeFacelet[i] = the two facelet indices of edge position i,
// (U/D/F/B facelet first where it applies).
const EDGE_FACELET = [
  [5, 10],  // UR
  [7, 19],  // UF
  [3, 37],  // UL
  [1, 46],  // UB
  [32, 16], // DR
  [28, 25], // DF
  [30, 43], // DL
  [34, 52], // DB
  [23, 12], // FR
  [21, 41], // FL
  [50, 39], // BL
  [48, 14], // BR
];
const FACE_CHARS = "URFDLB";

function solvedFaceletChar(idx) {
  if (idx < 9) return "U";
  if (idx < 18) return "R";
  if (idx < 27) return "F";
  if (idx < 36) return "D";
  if (idx < 45) return "L";
  return "B";
}

// Corner cubie j in the solved cube carries the colours of the faces of its
// three facelets in CORNER_FACELET[j] order (U/D colour first).
function cornerColours(j) {
  return CORNER_FACELET[j].map(solvedFaceletChar);
}

// Facelet -> cubie. Corner cubie j is identified by its solved colours
// (U/D colour first, then the other two clockwise); edge orientation is 0
// when the primary colour (U/D for UR..DB, F/B for FR..BR) sits on the
// first listed facelet.
export function faceletToCubie(facelets) {
  if (facelets.length !== 54) throw new Error("facelet string must be 54 chars");
  const cp = new Array(8), co = new Array(8);
  for (let i = 0; i < 8; i++) {
    const f = CORNER_FACELET[i];
    let ori = -1;
    for (let o = 0; o < 3; o++) {
      if (facelets[f[o]] === "U" || facelets[f[o]] === "D") { ori = o; break; }
    }
    if (ori < 0) throw new Error("corner " + i + " has no U/D colour");
    const ud = facelets[f[ori]];
    const c1 = facelets[f[(ori + 1) % 3]];
    const c2 = facelets[f[(ori + 2) % 3]];
    let cubie = -1;
    for (let j = 0; j < 8; j++) {
      const cols = cornerColours(j);
      if (cols[0] !== ud) continue;
      if (cols[1] === c1 && cols[2] === c2) { cubie = j; break; }
    }
    if (cubie < 0) throw new Error("bad corner at position " + i);
    cp[i] = cubie;
    co[i] = ori;
  }
  const ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 12; i++) {
    const f = EDGE_FACELET[i];
    const a = facelets[f[0]], b = facelets[f[1]];
    // Identify the cubie by its UNORDERED colour pair: a slice edge at a
    // U/D position has no U/D colour, so an ordered lookup by the
    // position's primary colour cannot find it.
    let edge = -1, c0 = null;
    for (let j = 0; j < 12; j++) {
      const g = EDGE_FACELET[j];
      const x = solvedFaceletChar(g[0]), y = solvedFaceletChar(g[1]);
      if ((x === a && y === b) || (x === b && y === a)) { edge = j; c0 = x; break; }
    }
    if (edge < 0) throw new Error("bad edge at position " + i);
    // cubieToFacelet puts the cubie's primary colour c0 on fl[eo], so
    // eo is the index of c0 among this position's two facelets.
    ep[i] = edge;
    eo[i] = (a === c0) ? 0 : 1;
  }
  return { cp, co, ep, eo };
}

export function cubieToFacelet(c) {
  const f = solvedFaceletString().split(""); // centres never move
  for (let i = 0; i < 8; i++) {
    const j = c.cp[i];
    const o = c.co[i];
    const cols = cornerColours(j);
    const fl = CORNER_FACELET[i];
    for (let k = 0; k < 3; k++) f[fl[(k + o) % 3]] = cols[k];
  }
  for (let i = 0; i < 12; i++) {
    const j = c.ep[i];
    const o = c.eo[i];
    const fl = EDGE_FACELET[i];
    const g = EDGE_FACELET[j];
    const c0 = solvedFaceletChar(g[0]), c1 = solvedFaceletChar(g[1]);
    f[fl[o]] = c0;
    f[fl[1 - o]] = c1;
  }
  return f.join("");
}

export function solvedFaceletString() {
  return "UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB";
}

// ---------------------------------------------------------------------------
// Coordinates (Kociemba two-phase)
// twist: 0..2186 (corner orientation, base 3 over first 7 corners)
// flip:  0..2047 (edge orientation, base 2 over first 11 edges)
// slice: 0..494  (rank of the sorted positions of the 4 middle-slice edges;
//                 solved cube has them at positions 8,9,10,11 -> rank 494)
// Phase 2 (inside G1): cornerPerm 0..40319, edgePermUD 0..40319,
// slicePerm 0..23.
// ---------------------------------------------------------------------------

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function binom(n, k) {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}

export function twistIndex(co) {
  let v = 0;
  for (let i = 6; i >= 0; i--) v = v * 3 + co[i];
  return v;
}
export function twistToCo(idx) {
  const co = new Array(8).fill(0);
  let s = 0;
  for (let i = 0; i < 7; i++) { co[i] = idx % 3; idx = Math.floor(idx / 3); s += co[i]; }
  co[7] = (3 - (s % 3)) % 3;
  return co;
}
export function flipIndex(eo) {
  let v = 0;
  for (let i = 10; i >= 0; i--) v = v * 2 + eo[i];
  return v;
}
export function flipToEo(idx) {
  const eo = new Array(12).fill(0);
  let s = 0;
  for (let i = 0; i < 11; i++) { eo[i] = idx % 2; idx = Math.floor(idx / 2); s += eo[i]; }
  eo[11] = s % 2;
  return eo;
}
export function sliceIndex(ep) {
  // sorted positions of the slice edges (ep value >= 8)
  const pos = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  return binom(pos[0], 1) + binom(pos[1], 2) + binom(pos[2], 3) + binom(pos[3], 4);
}
export function sliceToEp(idx) {
  const pos = [];
  let rem = idx;
  // unrank: find largest p3 with C(p3,4) <= rem, etc.
  let need = 4;
  for (let p = 11; p >= 0 && need > 0; p--) {
    const c = binom(p, need);
    if (c <= rem) { pos.unshift(p); rem -= c; need--; }
  }
  const ep = new Array(12).fill(-1);
  let sliceEdge = 8, udEdge = 0;
  for (let i = 0; i < 12; i++) {
    if (pos.includes(i)) ep[i] = sliceEdge++;
    else ep[i] = udEdge++;
  }
  return ep;
}
export function permIndex(p) {
  // factorial rank of permutation p (length n)
  let idx = 0;
  const n = p.length;
  for (let i = 0; i < n; i++) {
    let smaller = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) smaller++;
    idx += smaller * FACT[n - 1 - i];
  }
  return idx;
}
export function permFromIndex(idx, n) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const k = Math.floor(idx / f);
    idx -= k * f;
    p[i] = avail.splice(k, 1)[0];
  }
  return p;
}
export function cornerPermIndex(cp) { return permIndex(cp); }
export function edgePermUDIndex(ep) {
  // permutation of the 8 U/D edges (values 0..7) in positions 0..7
  const p = [];
  for (let i = 0; i < 8; i++) p.push(ep[i]);
  return permIndex(p);
}
export function slicePermIndex(ep) {
  const p = [];
  for (let i = 8; i < 12; i++) p.push(ep[i] - 8);
  return permIndex(p);
}
export function cornerPermToCp(idx) { return permFromIndex(idx, 8); }
export function edgePermUDToEp(idx) {
  const p = permFromIndex(idx, 8);
  const ep = new Array(12);
  for (let i = 0; i < 8; i++) ep[i] = p[i];
  for (let i = 8; i < 12; i++) ep[i] = i;
  return ep;
}
export function slicePermToEp(idx) {
  const p = permFromIndex(idx, 4);
  const ep = new Array(12);
  for (let i = 0; i < 8; i++) ep[i] = i;
  for (let i = 8; i < 12; i++) ep[i] = 8 + p[i - 8];
  return ep;
}

// ---------------------------------------------------------------------------
// Tables (built once at startup)
// ---------------------------------------------------------------------------

// Phase-2 moves: U U2 U' D D2 D' R2 L2 F2 B2 (indices into MOVE_NAMES)
export const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];
export const P2_FACE = P2_MOVES.map((m) => MOVE_FACE[m]);

export class Tables {
  constructor() {
    this.built = false;
  }
  build() {
    if (this.built) return;
    const t0 = Date.now();
    // --- coordinate move tables ---
    // twistMove[2187*18], flipMove[2048*18], sliceMove[495*18]
    this.twistMove = new Int16Array(2187 * 18);
    this.flipMove = new Int16Array(2048 * 18);
    this.sliceMove = new Int16Array(495 * 18);
    for (let t = 0; t < 2187; t++) {
      const base = solvedCubie();
      base.co = twistToCo(t);
      for (let m = 0; m < 18; m++) {
        this.twistMove[t * 18 + m] = twistIndex(applyMove(base, m).co);
      }
    }
    for (let f = 0; f < 2048; f++) {
      const base = solvedCubie();
      base.eo = flipToEo(f);
      for (let m = 0; m < 18; m++) {
        this.flipMove[f * 18 + m] = flipIndex(applyMove(base, m).eo);
      }
    }
    for (let s = 0; s < 495; s++) {
      const base = solvedCubie();
      base.ep = sliceToEp(s);
      for (let m = 0; m < 18; m++) {
        this.sliceMove[s * 18 + m] = sliceIndex(applyMove(base, m).ep);
      }
    }
    // phase-2 coordinate move tables: [coord][p2idx]
    this.cornerPermMove = new Int32Array(40320 * 10);
    this.edgePermMove = new Int32Array(40320 * 10);
    this.slicePermMove = new Int8Array(24 * 10);
    for (let c = 0; c < 40320; c++) {
      const base = solvedCubie();
      base.cp = cornerPermToCp(c);
      for (let k = 0; k < 10; k++) {
        this.cornerPermMove[c * 10 + k] = cornerPermIndex(applyMove(base, P2_MOVES[k]).cp);
      }
    }
    for (let e = 0; e < 40320; e++) {
      const base = solvedCubie();
      base.ep = edgePermUDToEp(e);
      for (let k = 0; k < 10; k++) {
        this.edgePermMove[e * 10 + k] = edgePermUDIndex(applyMove(base, P2_MOVES[k]).ep);
      }
    }
    for (let s = 0; s < 24; s++) {
      const base = solvedCubie();
      base.ep = slicePermToEp(s);
      for (let k = 0; k < 10; k++) {
        this.slicePermMove[s * 10 + k] = slicePermIndex(applyMove(base, P2_MOVES[k]).ep);
      }
    }
    // --- pruning tables via BFS ---
    this.sliceFlipPrun = bfs2(495, 2048, 494, 0, this.sliceMove, this.flipMove, 18);
    this.sliceTwistPrun = bfs2(495, 2187, 494, 0, this.sliceMove, this.twistMove, 18);
    this.sliceCornerPrun = bfs2(24, 40320, 0, 0, this.slicePermMove, this.cornerPermMove, 10);
    this.sliceEdgePrun = bfs2(24, 40320, 0, 0, this.slicePermMove, this.edgePermMove, 10);
    this.buildMs = Date.now() - t0;
    this.built = true;
  }
}

// BFS over (a, b) coordinate pairs; move tables are [coord*nMoves + move].
// Returns Int8Array of depths, size nA*nB, start state (a0, b0) = depth 0.
function bfs2(nA, nB, a0, b0, moveA, moveB, nMoves) {
  const size = nA * nB;
  const prun = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  const start = a0 * nB + b0;
  prun[start] = 0;
  let head = 0, tail = 0;
  queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++];
    const d = prun[cur];
    const a = Math.floor(cur / nB);
    const b = cur % nB;
    const baseA = a * nMoves, baseB = b * nMoves;
    for (let m = 0; m < nMoves; m++) {
      const na = moveA[baseA + m];
      const nb = moveB[baseB + m];
      const nidx = na * nB + nb;
      if (prun[nidx] === -1) {
        prun[nidx] = d + 1;
        queue[tail++] = nidx;
      }
    }
  }
  return prun;
}

export const SOLVED_SLICE = 494;

// ---------------------------------------------------------------------------
// Two-phase search (deterministic: fixed move order, fixed node budgets)
// ---------------------------------------------------------------------------

export const PHASE1_TRIES = 100;   // phase-1 candidates collected per depth
export const PHASE1_MAX_DEPTH = 12; // phase-1 depth cap: phase 1 must leave
// room for phase 2. (Without this cap the DFS finds the deepest phase-1
// solutions first, consuming the whole total budget and leaving phase 2
// with 0 moves — the solver then reports "no solution" for every cube.)
export const NODE_CAP = 10000000;  // search nodes per solve direction
export const MAX_TOTAL = 24;       // two-phase total length searched

export function inverseCubie(c) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[c.cp[i]] = i; co[c.cp[i]] = (3 - c.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[c.ep[i]] = i; eo[c.ep[i]] = c.eo[i]; }
  return { cp, co, ep, eo };
}

// Kociemba multiply: (a*b) = apply b, then a.
export function composeCubie(a, b) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) {
    cp[i] = a.cp[b.cp[i]];
    co[i] = (a.co[b.cp[i]] + b.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    ep[i] = a.ep[b.ep[i]];
    eo[i] = (a.eo[b.ep[i]] + b.eo[i]) % 2;
  }
  return { cp, co, ep, eo };
}

const ABORT = { aborted: true };

export class Solver {
  constructor(tables) {
    this.t = tables;
    this.nodes = 0;
    this.nodeCap = NODE_CAP;
  }

  h1(twist, flip, slice) {
    const a = this.t.sliceFlipPrun[slice * 2048 + flip];
    const b = this.t.sliceTwistPrun[slice * 2187 + twist];
    return a > b ? a : b;
  }
  h2(cp, ep, sp) {
    const a = this.t.sliceCornerPrun[sp * 40320 + cp];
    const b = this.t.sliceEdgePrun[sp * 40320 + ep];
    return a > b ? a : b;
  }
  checkNodes() {
    if (++this.nodes > this.nodeCap) throw ABORT;
  }

  // Phase-2 IDA* on a G1 state. Returns move indices or null.
  phase2Search(g1, limit) {
    const cp0 = cornerPermIndex(g1.cp);
    const ep0 = edgePermUDIndex(g1.ep);
    const sp0 = slicePermIndex(g1.ep);
    if (cp0 === 0 && ep0 === 0 && sp0 === 0) return [];
    const h0 = this.h2(cp0, ep0, sp0);
    for (let depth = h0; depth <= limit; depth++) {
      const r = this.phase2DFS(cp0, ep0, sp0, depth, -1, []);
      if (r) return r;
    }
    return null;
  }
  phase2DFS(cp, ep, sp, depth, prevFace, moves) {
    this.checkNodes();
    if (cp === 0 && ep === 0 && sp === 0) return moves.slice();
    if (depth === 0) return null;
    if (this.h2(cp, ep, sp) > depth) return null;
    for (let k = 0; k < 10; k++) {
      const f = P2_FACE[k];
      if (f === prevFace) continue;
      const ncp = this.t.cornerPermMove[cp * 10 + k];
      const nep = this.t.edgePermMove[ep * 10 + k];
      const nsp = this.t.slicePermMove[sp * 10 + k];
      moves.push(P2_MOVES[k]);
      const r = this.phase2DFS(ncp, nep, nsp, depth - 1, f, moves);
      moves.pop();
      if (r) return r;
    }
    return null;
  }

  // Phase-1 DFS enumerating G1 states. onSolution(moves, g1state) is called
  // for each phase-1 solution found (depth <= maxDepth); it returns false
  // to stop the enumeration. With exact=true, only solutions of length
  // exactly maxDepth are reported (a G1 state reached earlier on the path
  // is passed through, not reported).
  phase1DFS(twist, flip, slice, depthLeft, prevFace, moves, orig, onSolution, exact = false) {
    this.checkNodes();
    if (twist === 0 && flip === 0 && slice === SOLVED_SLICE) {
      if (!exact || depthLeft === 0) {
        const g1 = applyMoveString(orig, movesToString(moves));
        return onSolution(moves.slice(), g1);
      }
      // exact mode, reached G1 early: keep exploring deeper from here
    }
    if (depthLeft === 0) return true;
    if (this.h1(twist, flip, slice) > depthLeft) return true;
    for (let m = 0; m < 18; m++) {
      const f = MOVE_FACE[m];
      if (f === prevFace) continue;
      const nt = this.t.twistMove[twist * 18 + m];
      const nf = this.t.flipMove[flip * 18 + m];
      const ns = this.t.sliceMove[slice * 18 + m];
      moves.push(m);
      const cont = this.phase1DFS(nt, nf, ns, depthLeft - 1, f, moves, orig, onSolution, exact);
      moves.pop();
      if (!cont) return false;
    }
    return true;
  }

  // beatLength: only solutions strictly shorter than this are accepted
  // (used for the inverse direction once the forward direction has a
  // solution, so it does not burn its whole budget re-proving a tie).
  solveTwoPhase(cubie, beatLength = Infinity) {
    const t = this.t;
    const twist0 = twistIndex(cubie.co);
    const flip0 = flipIndex(cubie.eo);
    const slice0 = sliceIndex(cubie.ep);
    let best = null;
    try {
      // Iterative deepening on the phase-1 depth. For each depth, collect
      // phase-1 solutions, sort them by the lower bound (phase-1 length +
      // phase-2 heuristic), and try phase 2 in that order. This matters:
      // trying phase-1 solutions in raw DFS order wastes the node budget
      // on unpromising candidates and can miss the cube entirely.
      for (let d1 = 0; d1 <= PHASE1_MAX_DEPTH; d1++) {
        if (d1 >= beatLength) break; // a longer phase 1 cannot beat the target
        if (best && d1 >= best.length) break; // a longer phase 1 cannot beat best
        const cands = [];
        this.phase1DFS(twist0, flip0, slice0, d1, -1, [], cubie, (p1, g1) => {
          if (cands.length >= PHASE1_TRIES) return false;
          const lb = p1.length + this.h2(cornerPermIndex(g1.cp), edgePermUDIndex(g1.ep), slicePermIndex(g1.ep));
          cands.push({ p1, g1, lb });
          return true;
        }, true);
        cands.sort((a, b) => a.lb - b.lb);
        for (const c of cands) {
          if (c.lb >= beatLength) break; // sorted: nothing later can beat the target
          if (best && c.lb >= best.length) break; // sorted: nothing later can beat best
          // Only a total strictly better than the current best (and the
          // beat target) is worth searching for: cap the phase-2 depth
          // at that, not at MAX_TOTAL, or the search burns its whole
          // node budget proving long totals.
          const target = Math.min(best ? best.length : Infinity, beatLength);
          const p2limit = Math.min(MAX_TOTAL, target - 1) - c.p1.length;
          if (p2limit < 0) continue;
          const p2 = this.phase2Search(c.g1, p2limit);
          if (p2) {
            const total = c.p1.concat(p2);
            if (total.length < beatLength && (!best || total.length < best.length)) best = total;
          }
        }
      }
    } catch (e) {
      if (e !== ABORT) throw e;
      // node cap hit: fall through with whatever best we have (may be null)
    }
    return best;
  }

  // Solve one cube. Tries the cube and its inverse, keeps the shorter.
  solve(cubie) {
    this.nodes = 0;
    const fwd = this.solveTwoPhase(cubie);
    let best = fwd;
    // Inverse direction often finds a shorter two-phase path, but only
    // run it if it can still beat the forward solution.
    const invState = inverseCubie(cubie);
    this.nodes = 0;
    const inv = this.solveTwoPhase(invState, best ? best.length : Infinity);
    if (inv) {
      const invMoves = inv.slice().reverse().map((m) => {
        const p = MOVE_POWER[m];
        return m - p + 1 + (p === 1 ? 2 : p === 2 ? 1 : 0);
      });
      if (!best || invMoves.length < best.length) best = invMoves;
    }
    return best;
  }
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

function validateFacelets(s) {
  if (s.length !== 54) return "length " + s.length + " != 54";
  const counts = {};
  for (const ch of s) {
    if ("URFDLB".indexOf(ch) < 0) return "bad char " + ch;
    counts[ch] = (counts[ch] || 0) + 1;
  }
  for (const ch of "URFDLB") if (counts[ch] !== 9) return "face " + ch + " count " + (counts[ch] || 0);
  return null;
}

function readGraderInstances() {
  const inDir = process.env.MAKEFUN_INPUT_DIR;
  const outDir = process.env.MAKEFUN_OUTPUT_DIR;
  if (!inDir || !outDir) return null;
  try {
    if (!fs.existsSync(inDir) || !fs.statSync(inDir).isDirectory()) return null;
    const ids = fs.readdirSync(inDir).filter((n) => {
      try { return fs.statSync(path.join(inDir, n)).isDirectory(); } catch (e) { return false; }
    }).sort();
    const instances = [];
    for (const id of ids) {
      const p = path.join(inDir, id, "cube.txt");
      if (!fs.existsSync(p)) continue;
      const txt = fs.readFileSync(p, "utf8").replace(/\s+/g, "");
      if (txt) instances.push({ id, cube: txt });
    }
    if (instances.length) return { instances, outDir };
    // Fallback: cube*.txt directly under the input dir.
    const names = fs.readdirSync(inDir).filter((n) => /^cube.*\.txt$/i.test(n)).sort();
    const inst2 = [];
    for (const n of names) {
      const txt = fs.readFileSync(path.join(inDir, n), "utf8").replace(/\s+/g, "");
      if (txt) inst2.push({ id: n.replace(/\.txt$/i, ""), cube: txt });
    }
    if (inst2.length) return { instances: inst2, outDir };
  } catch (e) {
    return null;
  }
  return null;
}

function readCubeStrings() {
  const arg = process.argv[2];
  const tried = [];
  const tryFile = (p) => {
    tried.push(p);
    try {
      if (!fs.existsSync(p)) return null;
      if (fs.statSync(p).isDirectory()) {
        const names = fs.readdirSync(p).filter((n) => /^cube.*\.txt$/i.test(n)).sort();
        const out = [];
        for (const n of names) {
          const txt = fs.readFileSync(path.join(p, n), "utf8").replace(/\s+/g, "");
          if (txt) out.push(txt);
        }
        return out.length ? out : null;
      }
      const raw = fs.readFileSync(p, "utf8").replace(/\s+/g, "");
      if (!raw) return null;
      const out = [];
      for (let i = 0; i + 54 <= raw.length; i += 54) out.push(raw.slice(i, i + 54));
      return out.length ? out : null;
    } catch (e) {
      return null;
    }
  };
  if (arg) {
    const r = tryFile(arg);
    if (r) return r;
  }
  for (const p of ["cube.txt", "cubes.txt", path.join("bot", "cube.txt")]) {
    const r = tryFile(p);
    if (r) return r;
  }
  throw new Error("no cube input found (tried: " + tried.join(", ") + "). Pass a file or directory as argv[2].");
}

function main() {
  const grader = readGraderInstances();
  if (grader) {
    const tables = new Tables();
    tables.build();
    const solver = new Solver(tables);
    const answers = [];
    for (const inst of grader.instances) {
      const err = validateFacelets(inst.cube);
      if (err) throw new Error("invalid cube string: " + err + " (" + inst.cube.slice(0, 20) + "...)");
      const cubie = faceletToCubie(inst.cube);
      const moves = solver.solve(cubie);
      if (!moves) throw new Error("no solution found for cube " + inst.cube);
      const line = movesToString(moves);
      answers.push(line);
      const dir = path.join(grader.outDir, inst.id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "solution.txt"), line + "\n");
    }
    process.stdout.write(answers.join("\n") + "\n");
    return;
  }
  const cubes = readCubeStrings();
  const tables = new Tables();
  tables.build();
  const solver = new Solver(tables);
  const answers = [];
  for (const s of cubes) {
    const err = validateFacelets(s);
    if (err) throw new Error("invalid cube string: " + err + " (" + s.slice(0, 20) + "...)");
    const cubie = faceletToCubie(s);
    const moves = solver.solve(cubie);
    if (!moves) throw new Error("no solution found for cube " + s);
    answers.push(movesToString(moves));
  }
  const out = answers.join("\n") + "\n";
  process.stdout.write(out);
  try { fs.writeFileSync("solution.txt", out); } catch (e) { /* stdout is enough */ }
}

const entryPath = process.argv[1] ? path.resolve(process.argv[1]) : "";
const selfPath = new URL(import.meta.url).pathname;
if (entryPath === selfPath) main();

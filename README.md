# Rubik's Cube solver — make.fun bounty

**Bounty:** [Build the best Rubik's Cube solver, 29 November 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
— $175 USDC in escrow, 50 places paid (1st $35), ends **Wed Dec 2, 2026 12:00 UTC
(20:00 Asia/Shanghai)**. One program answers 10 scrambled 3×3 cubes in a
single run of at most 60 seconds; a reward needs a score strictly above
make.fun's own two-phase 1.0.0 house baseline.

## What it is

A single file, `main.ts` at the repository root (also copied to
`bot/main.ts`) — a dependency-free Kociemba two-phase solver
(cubie model, deterministic: fixed move order, fixed node budgets, no clock,
no randomness). Plain JavaScript syntax inside the `.ts` file, so Node 22
type-stripping runs it as-is. No build step, no dependencies.

- **Phase 1** searches (twist, flip, slice) coordinates with BFS pruning
  tables until the cube is in the subgroup G1; **phase 2** finishes it with
  U/D/R2/L2/F2/B2 moves.
- Phase-1 depth is capped at 12 and searched by iterative deepening;
  candidates are sorted by the lower bound (phase-1 length + phase-2
  heuristic) before phase 2 is attempted, and phase-2 depth is capped by
  the best total found so far — this is what makes the search both fast
  and short.
- Each cube is solved in both the forward and the inverse direction and
  the shorter solution is kept.

## Run it

```sh
node main.ts <cubes-file-or-dir>   # default: cube.txt / cubes.txt
```

Input shapes accepted (official starter kit verified 2026-11-30:
kit.json bundle_sha256 matches the bounty page, 46 files all match;
the harness mounts each cube as `i001/cube.txt` … `i010/cube.txt`
under `/input` and expects solutions under `/output`):

- a file holding one 54-char facelet string (Kociemba order, faces
  U R F D L B), or ten such strings concatenated / one per line;
- a directory of `cube*.txt` files.

Output: one move string per line on stdout, and the same in
`solution.txt`.

## Local results

| Test | Result |
|---|---|
| Official practice set, 10 cubes (`practice/input/i001–i010`) | 10/10 solved, mean **20.4** moves, max 22, ~3.3 s total; official baseline (two-phase 1.0.0) on the same 10: 10/10, mean **21.8** moves — ours shorter on 8, tied on 2, longer on 0 |
| 10 cubes (`dev/verify.mjs`, self-generated) | 10/10 solved, mean **19.9** moves, max 22, 1.3 s solve (+1.1 s table build) |
| 30 fresh cubes + 4 edge cases (`dev/validate30.mjs`) | 34/34 solved, random-cube mean **20.4** moves, max 22, 3.8 s solve |
| End-to-end CLI, 10 cubes (`dev/check_cli.mjs`) | 10/10 correct, mean **19.8** moves, whole process 2.1 s |

Par is scramble length − 2 (14–16). Mean excess over par is ≈ +4.9 moves
per cube. Every solution is verified against an independent 3D facelet
model (each sticker has a 3D position + normal; a face turn rotates the
layer), not just against the solver's own tables.

## Correctness notes

Two errors in the hand-written tables were caught by the 3D model and
fixed (see `dev/derive.mjs`, which re-derives all 24 move-table entries
from the geometry — all now match):

- `EDGE_FACELET`: DF is `[28,25]` and DB is `[34,52]` (they were swapped).
- `EO[R]` and `EO[L]` are all zero under the `cubieToFacelet` convention;
  the remembered Kociemba tables for R/L contradicted the geometry.

`dev/verify.mjs` also cross-checks cubie moves against the facelet model
on 200 random states (0 failures) and checks inverse/compose identities.

## Repo size

~61 KB (main.ts at root + bot/main.ts copy, LICENSE, README) — well under
the 1 MiB limit. No dependencies, no assets.

## Still to do before entry

1. **Create the public GitHub repo** with this project (the GitHub App
   create_repository call was rejected with 403, so this needs the
   GitHub website / browser flow).
2. **Connect a Solana wallet** — make.fun only links an existing wallet,
   it cannot create one in-site; a wallet is needed to sign the entry
   and to receive any USDC.
3. **Submit** (≤ 10/day, 20 total; the most recent submission before
   2026-12-02 20:00 Beijing time is the final entry). Official
   `grade-local` was not run here (no Docker on this VM); the practice-set
   comparison above against the official baseline bot is the measured
   evidence that this entry beats the house baseline.

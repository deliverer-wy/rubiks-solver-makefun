// File-interface entry point for the make.fun Rubik's Cube solver contest.
//
// The checker runs ONE `node main.ts` (Node 22, native TS type stripping)
// with the set mounted at /input and the answers expected at /output:
//   /input/<id>/cube.txt   ->   /output/<id>/solution.txt
// where <id> is i001..i010. solution.txt is one space-separated move string
// (half-turn metric), no trailing newline; an empty file means "no solution".
//
// Input/output directories, in order of precedence:
//   1. argv:  node main.ts [inputDir] [outputDir]
//   2. env:   MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR
//   3. default: /input and /output
//
// The program never reads the wall clock and never reads files outside the
// input/output directories, so two runs write identical bytes. It exits 0
// even if one cube fails: that cube gets an empty solution file instead of
// crashing the whole run (a nonzero exit would score every answer missing).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { solveFacelets } from "./solver.ts";

const inputDir = process.argv[2] ?? process.env.MAKEFUN_INPUT_DIR ?? "/input";
const outputDir = process.argv[3] ?? process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

const ids = readdirSync(inputDir).sort();
for (const id of ids) {
  let solution = "";
  try {
    const facelets = readFileSync(join(inputDir, id, "cube.txt"), "utf8").trim();
    if (!/^[URFDLB]{54}$/.test(facelets)) throw new Error(`${id}/cube.txt is not a 54-char facelet string`);
    solution = solveFacelets(facelets);
  } catch {
    solution = "";
  }
  mkdirSync(join(outputDir, id), { recursive: true });
  writeFileSync(join(outputDir, id, "solution.txt"), solution);
}

// Roblox breakout radar: rank small Roblox games that may pass 100,000
// total visits within the 30 days after the snapshot.
//
// Deterministic, offline, no dependencies: reads one snapshot JSON file and
// writes a ranked shortlist of eligible game ids (visits < 25,000).
//
// I/O contract (grader): input file <MAKEFUN_INPUT_DIR|/input>/<id>.in,
// output file <MAKEFUN_OUTPUT_DIR|/output>/<id>.out. Fallbacks: stdin in,
// stdout out. Optional CLI args: argv[2] = input path, argv[3] = output path.

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";

interface Game {
  id: string;
  name?: string;
  creator?: string;
  visits: number;
  favorites: number;
  avg_session_min: number;
  days_since_release: number;
  daily_visits: number[];
}

const ELIGIBLE_VISITS_MAX = 25000; // eligible: visits strictly below
const TARGET = 100000; // breakout threshold
const MAX_PICKS = 10;

function median(vals: number[]): number {
  if (vals.length === 0) return 0;
  const s = [...vals].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

// (second - first) / first; 0 when the base is empty (undefined ratio).
function growthRatio(cur: number, prev: number): number {
  return prev > 0 ? (cur - prev) / prev : 0;
}

// Platform-level growth from per-day sums:
// >= 14 days: last 7 vs the 7 before; shorter: two halves of what exists.
function seriesGrowth(daySums: number[]): number {
  const n = daySums.length;
  if (n === 0) return 0;
  let first: number;
  let second: number;
  if (n >= 14) {
    first = daySums.slice(n - 14, n - 7).reduce((a, b) => a + b, 0);
    second = daySums.slice(n - 7).reduce((a, b) => a + b, 0);
  } else {
    const cut = n >> 1;
    first = daySums.slice(0, cut).reduce((a, b) => a + b, 0);
    second = daySums.slice(cut).reduce((a, b) => a + b, 0);
  }
  return growthRatio(second, first);
}

// Known limitation (accepted, found on the p01 practice snapshot): a young
// game whose daily visits fall after release (g91975: 1195 -> 954 -> 810 over
// its first three days) can still break out even though its forecast is low,
// so it stays off the list. Boosting such falling launches hurt quiet and
// normal weeks, so the model deliberately takes this miss.
function analyze(g: Game, cap: number): number {
  const d = g.daily_visits ?? [];
  const n = d.length;

  // Level: median of nonzero days among the last 7.
  const level = median(d.slice(n - 7).filter((v) => v > 0));

  // Trimmed level: last 4 days' nonzero values, drop the max, average the rest.
  const nz4 = d.slice(n - 4).filter((v) => v > 0);
  let trimmed = 0;
  if (nz4.length === 1) {
    trimmed = nz4[0];
  } else if (nz4.length > 1) {
    const rest = [...nz4];
    let mi = 0;
    for (let i = 1; i < rest.length; i++) if (rest[i] > rest[mi]) mi = i;
    rest.splice(mi, 1);
    trimmed = rest.reduce((a, b) => a + b, 0) / rest.length;
  }

  // Pace: median ln(next/prev) over adjacent nonzero pairs of the last 10 days.
  const last10 = d.slice(n - 10);
  const logs: number[] = [];
  for (let i = 1; i < last10.length; i++) {
    if (last10[i - 1] > 0 && last10[i] > 0) logs.push(Math.log(last10[i] / last10[i - 1]));
  }
  const pace = median(logs);

  // Spike: last day over the median of the six days before it (0 if no prior nonzero).
  const prior6 = d.slice(Math.max(0, n - 7), Math.max(0, n - 1)).filter((v) => v > 0);
  const spike = prior6.length > 0 ? (n > 0 ? d[n - 1] : 0) / median(prior6) : 0;

  // Quality of retention.
  const favRatio = g.visits > 0 ? (g.favorites / g.visits) / 0.08 : 0;
  const q = 0.5 * Math.min(favRatio, 1) + 0.5 * Math.min(g.avg_session_min / 20, 1);

  // Daily growth rate.
  const nzDays = d.reduce((c, v) => c + (v > 0 ? 1 : 0), 0);
  let r = clamp(pace * 0.7, -0.02, cap);
  r = clamp(r * (0.6 + 0.8 * q), -0.02, cap);
  if (nzDays < 4) r = r / 2;

  const base = spike > 2.5 ? trimmed : level;
  let sum = 0;
  for (let t = 1; t <= 30; t++) sum += base * Math.pow(1 + r, t);
  return g.visits + sum;
}

// Negative or non-numeric daily counts are ignored (counted as zero).
function cleanDaily(d: unknown): number[] {
  if (!Array.isArray(d)) return [];
  const out: number[] = [];
  for (const v of d)
    out.push(typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
  return out;
}

function solve(text: string): string {
  const snap = JSON.parse(text) as { games?: Game[] };
  const games: Game[] = (Array.isArray(snap.games) ? snap.games : []).map((g) => ({
    ...g,
    daily_visits: cleanDaily(g.daily_visits),
  }));

  // Per-day sums across all games / only the big ones.
  let maxLen = 0;
  for (const g of games) maxLen = Math.max(maxLen, g.daily_visits?.length ?? 0);
  const plat = new Array<number>(maxLen).fill(0);
  const big = new Array<number>(maxLen).fill(0);
  for (const g of games) {
    const d = g.daily_visits ?? [];
    const isBig = (g.visits ?? 0) >= ELIGIBLE_VISITS_MAX;
    for (let i = 0; i < d.length; i++) {
      plat[i] += d[i];
      if (isBig) big[i] += d[i];
    }
  }
  const platGrowth = seriesGrowth(plat);
  const bigGrowth = seriesGrowth(big);

  // Nothing is breaking out: platform weak AND the big games shrink.
  if (platGrowth < 0.07 && bigGrowth < 0) return '{"ranked":[]}';

  const cap =
    platGrowth > 0.15 ? Math.min(0.2, 0.08 + (platGrowth - 0.15)) : 0.08;

  const eligible = games.filter((g) => (g.visits ?? 0) < ELIGIBLE_VISITS_MAX);
  const scored = eligible.map((g) => ({ id: String(g.id), f: analyze(g, cap) }));
  scored.sort((a, b) =>
    b.f !== a.f ? b.f - a.f : a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  );

  const nTarget = scored.filter((s) => s.f >= TARGET).length;
  const k = Math.min(MAX_PICKS, Math.max(3, nTarget), scored.length);
  return JSON.stringify({ ranked: scored.slice(0, k).map((s) => s.id) });
}

function fail(msg: string): never {
  process.stderr.write(`roblox-breakout-radar: ${msg}\n`);
  process.exit(1);
}

function readInput(): { text: string; name: string } {
  const argIn = process.argv[2];
  if (argIn) {
    let text: string;
    try {
      text = readFileSync(argIn, "utf8");
    } catch (err) {
      fail(`cannot read input file ${argIn}: ${(err as Error).message}`);
    }
    return { text, name: argIn };
  }
  const dir = process.env.MAKEFUN_INPUT_DIR ?? "/input";
  let files: string[] = [];
  try {
    files = readdirSync(dir).filter((f) => f.endsWith(".in")).sort();
  } catch {
    // No input dir: fall through to stdin (local dev only).
  }
  if (files.length > 0) {
    const name = files[0];
    let text: string;
    try {
      text = readFileSync(`${dir}/${name}`, "utf8");
    } catch (err) {
      fail(`cannot read input file ${dir}/${name}: ${(err as Error).message}`);
    }
    return { text, name };
  }
  return { text: readFileSync(0, "utf8"), name: "" };
}

function writeOutput(text: string, inName: string): void {
  const argOut = process.argv[3];
  if (argOut) {
    writeFileSync(argOut, text + "\n");
    return;
  }
  const dir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  if (existsSync(dir)) {
    const name = inName ? inName.replace(/\.in$/, "") + ".out" : "answer.out";
    writeFileSync(`${dir}/${name}`, text + "\n");
  } else {
    process.stdout.write(text + "\n");
  }
}

const { text, name } = readInput();
writeOutput(solve(text), name);

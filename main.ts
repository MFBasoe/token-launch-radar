// token-launch-radar — entrypoint (Node >= 22.18, standard library only).
//
// Grader:  node /bot/main.ts            (no arguments; env MAKEFUN_BOT_DIR / MAKEFUN_OUTPUT_DIR)
// Local:   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json|dir>
//
// What it does, in order: read the sealed snapshot once, score it with the
// calibrated model in lib/model.ts, refuse to continue if the board fails
// any gate row, then write board.json, data.js, a copy of dashboard/ and a
// copy of screenshots/, and finally dossier.json — last, because the scorer
// rebuilds the dossier from exactly those files and compares bytes.
// Deterministic: no clock, no randomness, every sort has a slug tie-break.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { boardIssue, buildRadar, dataJs, parseSnapshot } from "./lib/model.ts";
import { buildDossier } from "./vendor/makefun-board.ts";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const TEXT_CAP = 65536;
const SHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
const HTTP_IN_ATTR = /<[^>]+\s(?:href|src|action|poster)\s*=\s*["']https?:\/\//i;

function flagValue(name: string): string | undefined {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === `--${name}` && i + 1 < argv.length) return argv[i + 1];
    if (argv[i]!.startsWith(`--${name}=`)) return argv[i]!.slice(name.length + 3);
  }
  return undefined;
}

function fail(message: string, code = 1): never {
  process.stderr.write(`token-launch-radar: ${message}\n`);
  process.exit(code);
}

function resolveInput(): string {
  const given = flagValue("input") ?? "/input";
  const file = given.endsWith(".json") ? given : join(given, "snapshot.json");
  if (!existsSync(file)) fail(`no snapshot at ${file} — pass --input <snapshot.json|directory>`);
  return file;
}

function resolveOutput(): string {
  return flagValue("output") ?? process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
}

/** Copy the regular, non-dot files of one directory; return the names copied. */
function copyDir(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from).sort()) {
    if (name.startsWith(".")) continue;
    const src = join(from, name);
    if (!statSync(src).isFile()) continue;
    copyFileSync(src, join(to, name));
    names.push(name);
  }
  return names;
}

/** Gate row 1, local mirror: dashboard files exist and carry no http(s) link. */
function checkDashboard(outDir: string): void {
  const dir = join(outDir, "dashboard");
  const names = readdirSync(dir);
  if (!names.includes("index.html")) fail("dashboard/ has no index.html");
  if (!names.some((n) => n.endsWith(".css"))) fail("dashboard/ has no .css file");
  if (!names.some((n) => n.endsWith(".js"))) fail("dashboard/ has no .js file");
  for (const name of names) {
    const text = readFileSync(join(dir, name), "utf8");
    if (HTTP_IN_ATTR.test(text)) fail(`dashboard/${name} carries an http(s) address in an attribute`);
    if (/(?:from\s+|import\s*\(|require\s*\()\s*["']https?:\/\//.test(text)) fail(`dashboard/${name} imports an http(s) address`);
  }
}

const inputFile = resolveInput();
const outDir = resolveOutput();

const snap = parseSnapshot(readFileSync(inputFile, "utf8"));
const { board, radar, constants } = buildRadar(snap);

const issue = boardIssue(board, snap);
if (issue !== null) fail(`board fails its own gate check: ${issue}`);

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "board.json"), JSON.stringify({ rows: board }) + "\n");
writeFileSync(join(outDir, "data.js"), dataJs(radar));

const dashFiles = copyDir(join(ROOT, "dashboard"), join(outDir, "dashboard"));
const shots = copyDir(join(ROOT, "screenshots"), join(outDir, "screenshots"));
if (shots.length < 3 || shots.length > 4) fail(`screenshots/ holds ${shots.length} images — hand in 3 or 4`);
for (const name of shots) if (!SHOT_NAME.test(name)) fail(`screenshots/${name} has a name the dossier refuses`);
checkDashboard(outDir);

// Dossier LAST: it is rebuilt by the scorer from this exact /output.
writeFileSync(
  join(outDir, "dossier.json"),
  buildDossier(outDir, {
    text_max_bytes: TEXT_CAP,
    screenshots: { max: 4, max_bytes: 524288 },
    dashboard: { max_files: 400, max_bytes: 4194304 },
  }),
);

process.stdout.write(
  `token-launch-radar: ${snap.protocols.length} protocols, ${snap.watchlist.length} on the watchlist, ${board.length} rows (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token-launch-radar: calibrated base multiple ${constants.base_multiple} from ${constants.calibrated_from} live-token protocols (median mcap/TVL)\n` +
    `token-launch-radar: wrote board.json, data.js, dashboard/ (${dashFiles.length} files), screenshots/ (${shots.length} images), dossier.json\n`,
);

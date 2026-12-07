// token-launch-radar — the scoring core.
// Reads one frozen DefiLlama snapshot and turns it into a ranked radar of
// protocols that record no token yet. Everything here is arithmetic on the
// snapshot's own numbers: TVL, seven-day change, and how long a protocol has
// been listed while recording no token. No name is ever special-cased, no
// network is touched, and no clock is read, so two runs score identically.
//
// The one number we do not hand-pick is the base multiple. It is calibrated
// from the snapshot itself: the median market-cap / TVL ratio across the
// protocols that already trade and carry both figures. On the sealed
// snapshot that median is about 0.2138 (128 protocols with a positive
// market cap; 15 more record a token with a $0 cap and carry no figure to
// calibrate from, so they are left out). The dashboard shows
// the exact calibrated value it was run with, so the claim is checkable.

export type Proto = {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
};

export type Snap = {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Proto[];
  watchlist: string[];
};

export type Constants = {
  base_multiple: number;
  calibrated_from: number; // how many live-token protocols set the median
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
};

export const MODEL_VERSION = "radar-2-calibrated";
export const EARLY_COUNT = 160;
export const LIVE_COUNT = 24;
export const DAY_MS = 86400000;

// Fixed shape constants. Only base_multiple is data-derived (see above).
export const GROWTH_WEIGHT = 0.5;
export const GROWTH_FLOOR = -60;
export const GROWTH_CAP = 120;
export const MATURITY_FLOOR = 0.6;
export const MATURITY_RANGE = 0.4;
export const MATURITY_DAYS = 1095;
export const UNKNOWN_AGE = 365;

export class SnapError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "SnapError";
  }
}

export function isPreToken(p: Proto): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

export function isRankable(p: Proto): boolean {
  return isPreToken(p) && p.category !== "CEX" && !VERSIONED_NAME.test(p.name);
}

/** Whole days from listed_at to asOf, clamped at zero; null when unlisted. */
export function ageInDays(asOf: string, listedAt: string | null): number | null {
  if (!listedAt) return null;
  const a = Date.parse(asOf + "T00:00:00Z");
  const b = Date.parse(listedAt + "T00:00:00Z");
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Median of a sorted numeric list; the middle value (or mean of the two). */
export function medianOf(sorted: number[]): number {
  const n = sorted.length;
  if (n === 0) return 0.25;
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * Calibrate the base multiple from the snapshot: median mcap/TVL over every
 * protocol that trades and reports both numbers. Deterministic — the input
 * order is fixed by sorting the ratios.
 */
export function calibrate(snap: Snap): Constants {
  const ratios = snap.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)
    .map((p) => (p.mcap_usd as number) / p.tvl_usd)
    .sort((a, b) => a - b);
  const base = medianOf(ratios);
  return {
    base_multiple: base,
    calibrated_from: ratios.length,
    growth_weight: GROWTH_WEIGHT,
    growth_floor: GROWTH_FLOOR,
    growth_cap: GROWTH_CAP,
    maturity_floor: MATURITY_FLOOR,
    maturity_range: MATURITY_RANGE,
    maturity_days: MATURITY_DAYS,
    unknown_age_days: UNKNOWN_AGE,
  };
}

export type Score = {
  implied: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  age: number | null;
  baseUsd: number;
};

/** One protocol's implied value under the calibrated constants. */
export function scoreOne(p: Proto, asOf: string, c: Constants): Score {
  const age = ageInDays(asOf, p.listed_at);
  const raw = typeof p.change_7d === "number" && Number.isFinite(p.change_7d) ? p.change_7d : 0;
  const growthPct = Math.min(c.growth_cap, Math.max(c.growth_floor, raw));
  const growthMult = 1 + (growthPct / 100) * c.growth_weight;
  const ageUsed = age === null ? c.unknown_age_days : age;
  const maturityMult =
    c.maturity_floor + (Math.min(Math.max(ageUsed, 0), c.maturity_days) / c.maturity_days) * c.maturity_range;
  const baseUsd = p.tvl_usd * c.base_multiple;
  const implied = Math.max(1, Math.round(baseUsd * growthMult * maturityMult));
  return { implied, growthPct, growthMult, maturityMult, age, baseUsd };
}

export const round4 = (n: number): number => Math.round(n * 10000) / 10000;

export type Row = {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: "pre-token";
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
};

export type LiveRow = {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
};

// ---- farm plans -----------------------------------------------------------

function firstChain(p: Proto): string {
  return p.chains.length > 0 ? p.chains[0]! : "its main chain";
}

function capitalTier(tvl: number): number {
  if (tvl >= 5000000000) return 250;
  if (tvl >= 1000000000) return 150;
  if (tvl >= 100000000) return 100;
  return 50;
}

function holdTier(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

type Play = { open: string; weekly: string; watch: string };

/** The category decides what the farmer actually does; nothing else does. */
function playFor(p: Proto, capital: number, chain: string): Play {
  const cat = (p.category ?? "").toLowerCase();
  const n = p.name;
  if (cat.includes("lend") || cat.includes("cdp") || cat.includes("collateral")) {
    return {
      open: `Supply $${capital} of USDC to ${n} on ${chain} and leave the deposit earning.`,
      weekly: `Supply a little more or open one small borrow against the deposit each week.`,
      watch: `the borrow rate and the collateral ratio on ${n}'s own dashboard`,
    };
  }
  if (cat.includes("dex") || cat.includes("leveraged farm")) {
    return {
      open: `Provide $${capital} of liquidity to ${n}'s main pool on ${chain} and keep the position open.`,
      weekly: `Swap a small amount through the pool once a week and top the position up if it drifts.`,
      watch: `the pool's fees and the range on ${n}'s own page`,
    };
  }
  if (cat.includes("bridge") || cat.includes("canonical")) {
    return {
      open: `Bridge $${capital} of USDC into ${chain} through ${n} and put the bridged funds to work in its app.`,
      weekly: `Bridge a small amount back or across once a week so the route stays active.`,
      watch: `the bridge fee and the arrival time on ${n}'s own page`,
    };
  }
  if (cat.includes("staking") || cat.includes("restak")) {
    return {
      open: `Stake $${capital} of the chain's staking asset through ${n} and keep the receipt token.`,
      weekly: `Restake any rewards once a week instead of letting them sit idle.`,
      watch: `the staking yield and the unbonding time on ${n}'s own page`,
    };
  }
  if (cat.includes("yield") || cat.includes("curator") || cat.includes("allocator") || cat.includes("vault")) {
    return {
      open: `Deposit $${capital} into a ${n} vault on ${chain} and keep the vault shares.`,
      weekly: `Check the vault's yield once a week and move the deposit only if a better vault in the same app opens.`,
      watch: `the vault's yield and its fee on ${n}'s own page`,
    };
  }
  if (cat.includes("perpetual") || cat.includes("derivative") || cat.includes("options")) {
    return {
      open: `Deposit $${capital} of USDC as margin on ${n} and open one small hedged position.`,
      weekly: `Rebalance the hedge once a week and close it before it grows large.`,
      watch: `the funding rate and the margin ratio on ${n}'s own page`,
    };
  }
  if (cat.includes("rwa")) {
    return {
      open: `Mint $${capital} of the yield-bearing asset on ${n} on ${chain} and hold it.`,
      weekly: `Check the asset's yield accrual once a week and record the balance.`,
      watch: `the asset's yield and its backing on ${n}'s own page`,
    };
  }
  if (cat.includes("stable")) {
    return {
      open: `Mint or deposit $${capital} of the stable asset through ${n} on ${chain}.`,
      weekly: `Use the stable asset in one small on-chain action each week.`,
      watch: `the peg and the mint fee on ${n}'s own page`,
    };
  }
  if (cat.includes("prediction")) {
    return {
      open: `Fund $${capital} on ${n} and place one small market position.`,
      weekly: `Place one small position a week and never chase a loss with a bigger one.`,
      watch: `the market odds and the settlement time on ${n}'s own page`,
    };
  }
  return {
    open: `Deposit $${capital} of USDC into ${n} on ${chain} and keep the position open.`,
    weekly: `Make one qualifying action each week, such as a deposit, a swap or a vote.`,
    watch: `the points or rewards page on ${n}'s own site`,
  };
}

function asStep(text: string, cost: string, time: string): string {
  let s = `${text} Cost: ${cost}. Time: ${time}.`;
  if (s.length > 600) s = s.slice(0, 596) + "...";
  if (s.length < 20) s += " Hold the position and check the protocol's own page.";
  return s;
}

/** Six concrete steps for one protocol, each with a cost and a time. */
export function farmPlan(p: Proto, age: number | null): string[] {
  const chain = firstChain(p);
  const capital = capitalTier(p.tvl_usd);
  const hold = holdTier(age);
  const play = playFor(p, capital, chain);
  const gas = capital >= 150 ? 8 : 4;
  return [
    asStep(
      "Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.",
      "under $3 of gas for the first transaction",
      "5 minutes",
    ),
    asStep(play.open, `$${capital} of capital and about $${gas} of gas`, "15 minutes to set up"),
    asStep(play.weekly, "about $2 of gas a week", "10 minutes a week"),
    asStep(
      `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      `the $${capital} stays in the position`,
      `${hold} days`,
    ),
    asStep(
      `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes; never pay anyone to claim for you. Check ${play.watch}.`,
      "no fee to check, and never pay to claim",
      "10 minutes",
    ),
    asStep(
      "Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it cleanly.",
      "nothing but the log",
      "5 minutes",
    ),
  ];
}

// ---- board assembly -------------------------------------------------------

export type Radar = {
  as_of: string;
  source: string;
  floor_usd: number;
  model: Constants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  median_ratio: number;
  rows: {
    rank: number;
    slug: string;
    name: string;
    category: string | null;
    chains: string[];
    tvl_usd: number;
    change_7d: number | null;
    mcap_usd: number | null;
    listed_at: string | null;
    age_days: number | null;
    implied_value_usd: number;
    growth_multiplier: number;
    maturity_multiplier: number;
  }[];
  live: LiveRow[];
};

export function buildBoard(snap: Snap, c: Constants): Row[] {
  const bySlug = new Map(snap.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, Proto>();
  for (const slug of snap.watchlist) {
    const p = bySlug.get(slug);
    if (p) chosen.set(slug, p);
  }
  const early = snap.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snap.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_COUNT);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({ p, s: scoreOne(p, snap.as_of, c) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((x, i) => ({
    rank: i + 1,
    slug: x.p.slug,
    name: x.p.name,
    category: x.p.category,
    chains: x.p.chains,
    tvl_usd: x.p.tvl_usd,
    change_7d: x.p.change_7d,
    mcap_usd: x.p.mcap_usd,
    listed_at: x.p.listed_at,
    gecko_id: x.p.gecko_id,
    symbol: x.p.symbol,
    token_status: "pre-token" as const,
    age_days: x.s.age,
    implied_value_usd: x.s.implied,
    model: {
      base_multiple: c.base_multiple,
      growth_pct: x.s.growthPct,
      growth_multiplier: round4(x.s.growthMult),
      maturity_multiplier: round4(x.s.maturityMult),
      age_days: x.s.age,
    },
    farm_steps: farmPlan(x.p, x.s.age),
  }));
}

export function liveSet(snap: Snap): LiveRow[] {
  return snap.protocols
    .filter((p) => !isPreToken(p) && p.category !== "CEX")
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_COUNT)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

export function buildRadar(snap: Snap): { board: Row[]; radar: Radar; constants: Constants } {
  const c = calibrate(snap);
  const board = buildBoard(snap, c);
  const live = liveSet(snap);
  const early = board.filter((r) => !snap.watchlist.includes(r.slug)).length;
  const radar: Radar = {
    as_of: snap.as_of,
    source: snap.source,
    floor_usd: snap.floor_usd,
    model: c,
    model_version: MODEL_VERSION,
    watchlist_size: snap.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    median_ratio: c.base_multiple,
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      category: r.category,
      chains: r.chains,
      tvl_usd: r.tvl_usd,
      change_7d: r.change_7d,
      mcap_usd: r.mcap_usd,
      listed_at: r.listed_at,
      age_days: r.age_days,
      implied_value_usd: r.implied_value_usd,
      growth_multiplier: r.model.growth_multiplier,
      maturity_multiplier: r.model.maturity_multiplier,
    })),
    live,
  };
  return { board, radar, constants: c };
}

export function parseSnapshot(text: string): Snap {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapError("snapshot.json is not JSON");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new SnapError("snapshot.json is not a JSON object");
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapError("snapshot.json has no as_of date");
  if (typeof o.source !== "string") throw new SnapError("snapshot.json has no source");
  if (typeof o.floor_usd !== "number" || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0)
    throw new SnapError("snapshot.json has no floor_usd");
  if (!Array.isArray(o.protocols)) throw new SnapError("snapshot.json has no protocols array");
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== "string"))
    throw new SnapError("snapshot.json has no watchlist of slugs");
  const protocols: Proto[] = o.protocols.map((v, i) => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) throw new SnapError(`protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== "string" || typeof p.name !== "string" || typeof p.tvl_usd !== "number" || !Number.isFinite(p.tvl_usd))
      throw new SnapError(`protocol ${i} lacks a slug, a name or a TVL`);
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === "string" ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((x): x is string => typeof x === "string") : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === "number" && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === "number" && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === "string" ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === "string" ? p.gecko_id : null,
      symbol: typeof p.symbol === "string" ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** First gate failure found in a board, or null when it passes. */
export function boardIssue(board: Row[], snap: Snap): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snap.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(", ")}`;
  if (slugs.size !== board.length) return "board repeats a slug";
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++)
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd)
    return "all rows share the same implied value";
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100000000000000)
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  return null;
}

export function dataJs(radar: Radar): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

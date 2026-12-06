// Token Radar — model `radar-2` (make.fun token-radar-01).
//
// A launch radar built from one sealed snapshot (as_of 2026-11-14).
// It scores every pre-token protocol, values it as if it issued a token
// today, ranks the board by that implied value, and gives every row a
// farm plan. Nothing here is a launch probability: the launch score L
// is a resemblance SCORE (0..1), the implied value is a modelled token
// market cap if issued today, and the allocation chance is unknowable
// from this snapshot, so it is never estimated — only ranged.
//
// The design is specified in research/model-design.md,
// research/valuation-model.md, research/ranking-strategy.md,
// research/farming-model.md and research/model-architecture.md
// (reconciled 2026-12-07). Every constant below is PROPOSED unless
// marked COMPUTED from the snapshot; the dashboard shows the same
// constants, so a reader can re-implement the model from the page alone.
//
// Pure functions only: no randomness, no clock, no network, no file
// access. The same snapshot bytes always produce the same board bytes.

import { farmSteps, type FarmPlan } from './farm.ts';

// ---------------------------------------------------------------------------
// Snapshot types
// ---------------------------------------------------------------------------

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  symbol: string | null;
  gecko_id: string | null;
  mcap_usd: number | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

// ---------------------------------------------------------------------------
// Model constants (PROPOSED unless marked COMPUTED)
// ---------------------------------------------------------------------------

export const MODEL_VERSION = 'radar-2';
export const AS_OF = '2026-11-14';
export const FLOOR_USD = 50_000_000;

// Launch score L: global prior and Bayesian smoothing (COMPUTED counts,
// PROPOSED prior). p0 = 416/758 rounded to 3dp; alpha = 10.
export const PRIOR_P0 = 0.549;
export const SMOOTH_ALPHA = 10;
// Growth re-centring: the file median change_7d, rounded to 2dp
// (COMPUTED: the exact median is -8.23335%; -8.23 reproduces the
// worked examples in the research docs exactly).
export const MEDIAN_GROWTH = -8.23;
// f_size centre: log10 of the file median TVL ($33.7M -> 7.528).
export const LOG_TVL_CENTRE = 7.528;

export const TIER_HIGH = 0.3;
export const TIER_MID = 0.2;
export const TIER_LOW = 0.12;
export const TIER_DEFAULT = 0.15;

export const HIGH_CATEGORIES = new Set(['Lending', 'Dexs']);
export const MID_CATEGORIES = new Set([
  'Yield',
  'Yield Aggregator',
  'Basis Trading',
  'CDP',
  'Bridge',
  'Liquid Staking',
  'RWA',
  'Derivatives',
  'Staking Pool',
  'Liquid Restaking',
  'Restaking',
]);
export const LOW_CATEGORIES = new Set([
  'Risk Curators',
  'Onchain Capital Allocator',
  'Chain',
  'CeDeFi',
  'Insurance',
  'Governance Incentives',
  'Payments',
  'Collateral Markets',
  'Stablecoin Wrapper',
]);

// Farmability tiers (PROPOSED) for the F component of S.
export const FARM_HIGH = new Set([
  'Dexs',
  'Lending',
  'Yield',
  'Yield Aggregator',
  'CDP',
  'Basis Trading',
  'Liquid Staking',
  'Staking Pool',
  'Restaking',
]);
export const FARM_MID = new Set([
  'Risk Curators',
  'Onchain Capital Allocator',
  'Chain',
  'Bridge',
  'Canonical Bridge',
]);
export const FARM_LOW = new Set([
  'RWA',
  'Insurance',
  'CeDeFi',
  'Payments',
  'Stablecoin Wrapper',
]);

// Chains that count as liquid for the F component (the eight chains
// with the largest protocol counts in the file — a coverage fact).
export const LIQUID_CHAINS = new Set([
  'Ethereum',
  'Base',
  'Arbitrum',
  'Solana',
  'Binance',
  'Optimism',
  'Avalanche',
  'Polygon',
]);

// A version marker at the end of a name: a pool of another protocol,
// not a launch subject (starter's VERSIONED, kept).
export const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

const DAY_MS = 86_400_000;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export function clamp(value: number, low: number, high: number): number {
  return value < low ? low : value > high ? high : value;
}

export function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

/** Days from `listedAt` (YYYY-MM-DD) to the snapshot date; null if unknown. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const start = Date.parse(`${listedAt.slice(0, 10)}T00:00:00Z`);
  const end = Date.parse(`${asOf.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.floor((end - start) / DAY_MS);
}

/** Pre-token: the record carries no token (all three indicators null). */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.symbol === null && p.gecko_id === null && p.mcap_usd === null;
}

/** Rankable: pre-token, not a CEX, and the name is not version-marked. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

// ---------------------------------------------------------------------------
// Category statistics (COMPUTED from the snapshot)
// ---------------------------------------------------------------------------

export interface CategoryStats {
  n: number;
  k: number; // protocols in the category that record a token (symbol set)
  pCat: number; // smoothed prevalence: (k + alpha*p0) / (n + alpha)
}

export function categoryStats(protocols: SnapshotProtocol[]): Map<string, CategoryStats> {
  const counts = new Map<string, { n: number; k: number }>();
  for (const p of protocols) {
    const entry = counts.get(p.category) ?? { n: 0, k: 0 };
    entry.n += 1;
    if (p.symbol !== null) entry.k += 1;
    counts.set(p.category, entry);
  }
  const out = new Map<string, CategoryStats>();
  for (const [category, { n, k }] of counts) {
    out.set(category, {
      n,
      k,
      pCat: (k + SMOOTH_ALPHA * PRIOR_P0) / (n + SMOOTH_ALPHA),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Valuation: implied_value_usd = TVL x M_cat x growth_mult x maturity_mult
// ---------------------------------------------------------------------------

/**
 * The category multiple tier (valuation-model.md section 3).
 * Rule order: the named lists first; then small-n (n <= 5) -> default
 * (a peer set that small cannot support its own tier); then fewer than
 * 5 token-bearing protocols with n > 5 -> low; otherwise default.
 */
export function categoryMultiple(category: string, stats: CategoryStats | undefined): number {
  if (HIGH_CATEGORIES.has(category)) return TIER_HIGH;
  if (MID_CATEGORIES.has(category)) return TIER_MID;
  if (LOW_CATEGORIES.has(category)) return TIER_LOW;
  if (stats === undefined || stats.n <= 5) return TIER_DEFAULT;
  if (stats.k < 5) return TIER_LOW;
  return TIER_DEFAULT;
}

export function tierName(multiple: number): string {
  if (multiple === TIER_HIGH) return 'high';
  if (multiple === TIER_MID) return 'mid';
  if (multiple === TIER_LOW) return 'low';
  return 'default';
}

/** Growth factor, re-centred on the week's median (valuation section 4). */
export function growthFactor(change7d: number | null): { g: number; mult: number; known: boolean } {
  const g = change7d === null ? MEDIAN_GROWTH : clamp(change7d, -60, 120);
  const mult = clamp(1 + ((g + 8.23) / 100) * 0.5, 0.7, 1.6);
  return { g, mult, known: change7d !== null };
}

/** Maturity factor (valuation section 5). Unknown age falls back to 365d, flagged. */
export function maturityFactor(age: number | null): { mult: number; ageUsed: number; known: boolean } {
  const ageUsed = age === null ? 365 : age;
  return { mult: 0.8 + 0.2 * (Math.min(ageUsed, 1095) / 1095), ageUsed, known: age !== null };
}

export interface Valuation {
  implied: number;
  multiple: number;
  multipleTier: string;
  growthMult: number;
  growthPct: number;
  growthKnown: boolean;
  maturityMult: number;
  ageUsed: number;
  ageKnown: boolean;
  bandLow: number;
  bandHigh: number;
}

export function valueProtocol(
  p: SnapshotProtocol,
  age: number | null,
  stats: CategoryStats | undefined,
): Valuation {
  const multiple = categoryMultiple(p.category, stats);
  const growth = growthFactor(p.change_7d);
  const maturity = maturityFactor(age);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growth.mult * maturity.mult));
  // Uncertainty band (valuation section 7.2): x2 each way for high/mid
  // tiers, x3 for low/default; unknown age widens one further step (x1.5).
  let divisor = multiple === TIER_HIGH || multiple === TIER_MID ? 2 : 3;
  if (!maturity.known) divisor *= 1.5;
  return {
    implied,
    multiple,
    multipleTier: tierName(multiple),
    growthMult: growth.mult,
    growthPct: growth.g,
    growthKnown: growth.known,
    maturityMult: maturity.mult,
    ageUsed: maturity.ageUsed,
    ageKnown: maturity.known,
    bandLow: Math.max(1, Math.round(implied / divisor)),
    bandHigh: Math.round(implied * divisor),
  };
}

// ---------------------------------------------------------------------------
// Launch score L (model-design.md section 5) — a SCORE, never a probability
// ---------------------------------------------------------------------------

export function ageFactor(age: number | null): number {
  if (age === null) return 0.45;
  if (age < 90) return 0.25;
  if (age < 180) return 0.4;
  if (age < 365) return 0.6;
  if (age < 730) return 0.75;
  if (age < 1095) return 0.6;
  return 0.4;
}

export interface LaunchScore {
  l: number;
  pCat: number;
  fAge: number;
  fSize: number;
  fGrowth: number;
  fChains: number;
}

export function launchScore(
  p: SnapshotProtocol,
  age: number | null,
  stats: CategoryStats | undefined,
): LaunchScore {
  const pCat = stats === undefined ? PRIOR_P0 : stats.pCat;
  const fAge = ageFactor(age);
  const fSize = clamp(0.5 + (Math.log10(p.tvl_usd) - LOG_TVL_CENTRE) / 4, 0, 1);
  const growth = growthFactor(p.change_7d);
  const fGrowth = clamp(0.5 + (growth.g + 8.23) / 100, 0, 1);
  const fChains = 0.3 + 0.7 * (Math.min(p.chains.length, 8) / 8);
  return {
    l: 0.5 * pCat + 0.2 * fAge + 0.1 * fSize + 0.1 * fGrowth + 0.1 * fChains,
    pCat,
    fAge,
    fSize,
    fGrowth,
    fChains,
  };
}

// ---------------------------------------------------------------------------
// Composite score S (ranking-strategy.md sections 1-2)
// ---------------------------------------------------------------------------

export function farmability(category: string): number {
  if (FARM_HIGH.has(category)) return 0.9;
  if (FARM_MID.has(category)) return 0.7;
  if (FARM_LOW.has(category)) return 0.4;
  return 0.6;
}

export function compTier(multiple: number): number {
  if (multiple === TIER_HIGH) return 1.0;
  if (multiple === TIER_MID) return 0.7;
  if (multiple === TIER_LOW) return 0.4;
  return 0.55;
}

export interface CompositeScore {
  s: number;
  sRounded: number;
  v: number;
  u: number;
  c: number;
  f: number;
  r: number;
  riskFlags: string[];
}

export function compositeScore(
  p: SnapshotProtocol,
  age: number | null,
  valuation: Valuation,
  launch: LaunchScore,
): CompositeScore {
  const v = clamp((Math.log10(valuation.implied) - 6) / 3, 0, 1);
  const expected = launch.l * valuation.implied;
  const u = clamp((Math.log10(expected) - 6) / 3, 0, 1);
  const c =
    0.4 * (age === null ? 0 : 1) +
    0.3 * (p.change_7d === null ? 0 : 1) +
    0.3 * compTier(valuation.multiple);
  const chainAccess = p.chains.some((chain) => LIQUID_CHAINS.has(chain)) ? 1.0 : 0.6;
  const f = 0.7 * farmability(p.category) + 0.3 * chainAccess;
  const riskFlags: string[] = [];
  if (age === null) riskFlags.push('age unknown');
  if (valuation.multiple === TIER_LOW || valuation.multiple === TIER_DEFAULT) {
    riskFlags.push('low/default valuation tier');
  }
  if (
    p.change_7d !== null &&
    (p.change_7d <= -60 || p.change_7d >= 120 || Math.abs(p.change_7d) > 50)
  ) {
    riskFlags.push('growth at clamp bound or |change_7d| > 50%');
  }
  if (p.chains.length === 1) riskFlags.push('single chain');
  const r = 1 - 0.25 * riskFlags.length;
  const s = 0.25 * launch.l + 0.25 * v + 0.2 * u + 0.1 * c + 0.1 * f + 0.1 * r;
  return { s, sRounded: round6(s), v, u, c, f, r, riskFlags };
}

// ---------------------------------------------------------------------------
// Board rows
// ---------------------------------------------------------------------------

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  // Display / audit fields (extra keys are allowed by the gate).
  tvl_usd: number;
  category: string;
  chains: string[];
  chain: string;
  watchlist: boolean;
  age_days: number | null;
  age_known: boolean;
  growth_pct: number;
  growth_known: boolean;
  multiple: number;
  multiple_tier: string;
  growth_mult: number;
  maturity_mult: number;
  band_low_usd: number;
  band_high_usd: number;
  launch_score: number;
  launch_p_cat: number;
  launch_f_age: number;
  launch_f_size: number;
  launch_f_growth: number;
  launch_f_chains: number;
  score: number;
  score_v: number;
  score_u: number;
  score_c: number;
  score_f: number;
  score_r: number;
  risk_flags: string[];
  expected_upside_usd: number;
  farm: FarmPlan;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string;
  symbol: string | null;
  mcap_usd: number;
  tvl_usd: number;
  chains: string[];
}

export interface RadarData {
  as_of: string;
  model_version: string;
  floor_usd: number;
  board_size: number;
  watchlist_size: number;
  early_size: number;
  live_size: number;
  rows: BoardRow[];
  live: LiveRow[];
  meta: {
    prior_p0: number;
    smooth_alpha: number;
    median_growth_pct: number;
    log_tvl_centre: number;
    tiers: { high: number; mid: number; low: number; def: number };
    weights: { l: number; v: number; u: number; c: number; f: number; r: number };
    capital_bands: string;
    hold_rule: string;
    gas_note: string;
    allocation_note: string;
    reward_note: string;
  };
}

export interface BoardSummary {
  boardSize: number;
  watchlistSize: number;
  earlySize: number;
  liveSize: number;
}

function scoreRow(
  p: SnapshotProtocol,
  snapshot: Snapshot,
  stats: Map<string, CategoryStats>,
  watchlist: boolean,
): BoardRow {
  const age = ageDays(snapshot.as_of, p.listed_at);
  const catStats = stats.get(p.category);
  const valuation = valueProtocol(p, age, catStats);
  const launch = launchScore(p, age, catStats);
  const composite = compositeScore(p, age, valuation, launch);
  const farm = farmSteps(p, age);
  return {
    slug: p.slug,
    name: p.name,
    rank: 0, // assigned after sorting
    implied_value_usd: valuation.implied,
    farm_steps: farm.steps.map((step) => step.text),
    tvl_usd: p.tvl_usd,
    category: p.category,
    chains: p.chains,
    chain: farm.chain,
    watchlist,
    age_days: age,
    age_known: valuation.ageKnown,
    growth_pct: valuation.growthPct,
    growth_known: valuation.growthKnown,
    multiple: valuation.multiple,
    multiple_tier: valuation.multipleTier,
    growth_mult: valuation.growthMult,
    maturity_mult: valuation.maturityMult,
    band_low_usd: valuation.bandLow,
    band_high_usd: valuation.bandHigh,
    launch_score: round6(launch.l),
    launch_p_cat: round6(launch.pCat),
    launch_f_age: launch.fAge,
    launch_f_size: round6(launch.fSize),
    launch_f_growth: round6(launch.fGrowth),
    launch_f_chains: round6(launch.fChains),
    score: composite.sRounded,
    score_v: round6(composite.v),
    score_u: round6(composite.u),
    score_c: round6(composite.c),
    score_f: round6(composite.f),
    score_r: round6(composite.r),
    risk_flags: composite.riskFlags,
    expected_upside_usd: Math.round(launch.l * valuation.implied),
    farm,
  };
}

export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const stats = categoryStats(snapshot.protocols);
  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const rows: BoardRow[] = [];
  const seen = new Set<string>();
  // The watchlist first: every watchlist protocol is on the board.
  for (const slug of snapshot.watchlist) {
    const p = bySlug.get(slug);
    if (p === undefined) continue;
    rows.push(scoreRow(p, snapshot, stats, true));
    seen.add(slug);
  }
  // Then every rankable pre-token protocol below the floor.
  for (const p of snapshot.protocols) {
    if (seen.has(p.slug)) continue;
    if (!isRankable(p)) continue;
    if (p.tvl_usd >= snapshot.floor_usd) continue;
    rows.push(scoreRow(p, snapshot, stats, false));
    seen.add(p.slug);
  }
  // Published rank: implied value descending, tie-break S descending
  // (S rounded to 6dp), then slug ascending. The gate requires rank to
  // follow implied value; S orders rows only where values tie.
  rows.sort((a, b) => {
    if (b.implied_value_usd !== a.implied_value_usd) return b.implied_value_usd - a.implied_value_usd;
    if (b.score !== a.score) return b.score - a.score;
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });
  rows.forEach((row, index) => {
    row.rank = index + 1;
  });
  return rows;
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX' && p.mcap_usd !== null)
    .sort((a, b) => (b.mcap_usd as number) - (a.mcap_usd as number))
    .slice(0, 24)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      symbol: p.symbol,
      mcap_usd: p.mcap_usd as number,
      tvl_usd: p.tvl_usd,
      chains: p.chains,
    }));
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData; summary: BoardSummary } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    model_version: MODEL_VERSION,
    floor_usd: snapshot.floor_usd,
    board_size: board.length,
    watchlist_size: snapshot.watchlist.length,
    early_size: board.length - snapshot.watchlist.length,
    live_size: live.length,
    rows: board,
    live,
    meta: {
      prior_p0: PRIOR_P0,
      smooth_alpha: SMOOTH_ALPHA,
      median_growth_pct: MEDIAN_GROWTH,
      log_tvl_centre: LOG_TVL_CENTRE,
      tiers: { high: TIER_HIGH, mid: TIER_MID, low: TIER_LOW, def: TIER_DEFAULT },
      weights: { l: 0.25, v: 0.25, u: 0.2, c: 0.1, f: 0.1, r: 0.1 },
      capital_bands: 'TVL >= $5B $250; $1-5B $150; $200M-1B $100; $50-200M $75; $10-50M $50; under $10M $25 (USDC, single position).',
      hold_rule: 'Age unknown 30d; under 180d 60d; 180-364d 45d; 365d or older 30d; one qualifying action per week.',
      gas_note: 'Gas ranges are ASSUMPTIONS, not measured fees: Ethereum $3-$20/tx; EVM L2s $0.10-$1.00; Binance $0.05-$0.50; Solana $0.01-$0.10; other chains $0.10-$2.00. Check live before any transaction.',
      allocation_note: 'The chance of receiving any allocation is UNKNOWABLE from this snapshot. Planning ranges only, never a point estimate: low 0-5%, base 5-15%, high 15-30%. P = 0 is always in the range.',
      reward_note: 'Reward values $0 / $100 / $500 / $2,000 are illustrative scenarios, not predictions. Rewards are not guaranteed.',
    },
  };
  return {
    board,
    radar,
    summary: {
      boardSize: board.length,
      watchlistSize: snapshot.watchlist.length,
      earlySize: board.length - snapshot.watchlist.length,
      liveSize: live.length,
    },
  };
}

// ---------------------------------------------------------------------------
// Snapshot parsing + board validation
// ---------------------------------------------------------------------------

export class SnapshotError extends Error {}

export function parseSnapshot(text: string): Snapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot is not valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new SnapshotError('snapshot is not an object');
  }
  const data = parsed as Record<string, unknown>;
  if (!Array.isArray(data.protocols) || !Array.isArray(data.watchlist)) {
    throw new SnapshotError('snapshot needs protocols[] and watchlist[]');
  }
  if (typeof data.as_of !== 'string' || typeof data.floor_usd !== 'number') {
    throw new SnapshotError('snapshot needs as_of and floor_usd');
  }
  return parsed as Snapshot;
}

/**
 * The board the gate refuses, or null when it passes: rows in range,
 * watchlist covered, ranks exactly 1..N, implied value non-increasing
 * with rank and not all equal, slugs unique and from the snapshot,
 * farm steps 3-12 strings of 20-600 characters each.
 */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) {
    return `board holds ${board.length} rows, outside 100-4000`;
  }
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  for (const row of board) {
    if (!slugs.has(row.slug)) return `row names ${row.slug}, not in the snapshot`;
    if (seen.has(row.slug)) return `slug ${row.slug} appears twice`;
    seen.add(row.slug);
    if (typeof row.name !== 'string' || row.name.length === 0) return `row ${row.slug} has no name`;
    if (!Number.isSafeInteger(row.rank) || row.rank < 1) return `row ${row.slug} has a bad rank`;
    if (!Number.isSafeInteger(row.implied_value_usd) || row.implied_value_usd < 1) {
      return `row ${row.slug} has a bad implied value`;
    }
    if (row.implied_value_usd > 100_000_000_000_000) return `row ${row.slug} exceeds the value cap`;
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `row ${row.slug} has ${row.farm_steps.length} farm steps, outside 3-12`;
    }
    for (const step of row.farm_steps) {
      const trimmed = step.trim();
      if (trimmed.length < 20 || trimmed.length > 600) {
        return `row ${row.slug} has a farm step of ${trimmed.length} characters, outside 20-600`;
      }
    }
  }
  const ranks = board.map((row) => row.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i += 1) {
    if (ranks[i] !== i + 1) return `ranks are not exactly 1..${board.length}`;
  }
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i += 1) {
    if (byRank[i].implied_value_usd > byRank[i - 1].implied_value_usd) {
      return `implied value rises from rank ${byRank[i - 1].rank} to rank ${byRank[i].rank}`;
    }
  }
  if (byRank.every((row) => row.implied_value_usd === byRank[0].implied_value_usd)) {
    return 'every implied value is the same: not a ranking';
  }
  for (const slug of snapshot.watchlist) {
    if (!seen.has(slug)) return `watchlist slug ${slug} is missing from the board`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

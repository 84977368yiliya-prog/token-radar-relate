#!/usr/bin/env node
// Token Radar — live skill version (model radar-2, same scoring as the
// make.fun token-radar-01 entry, but with LIVE data on every run).
//
// Fetches the current DefiLlama protocols list, keeps only pre-token
// protocols, and ranks them by implied launch value. There is NO bundled
// snapshot in this package: if the live fetch fails, this script exits
// non-zero and prints a clear error instead of silently serving stale
// data. That is deliberate — buyers pay for current data, not a
// November 2026 snapshot.
//
// Usage:
//   node scripts/fetch-rank.mjs [--output <dir>] [--input <protocols.json>]
//   node scripts/fetch-rank.mjs --help
//
//   --output  output directory (default: out/ next to this package root)
//   --input   use a DefiLlama /protocols JSON file already fetched by the
//             agent (e.g. via an Agensi HTTP/web-fetch tool) instead of
//             fetching it here. The file must be a fresh live fetch from
//             this run — never a stored snapshot.
//
// Outputs (into --output):
//   board.json  full ranked board, one row per pre-token protocol
//   top10.md    short top-10 markdown table
// Stdout prints a one-line summary with the fetch timestamp.
//
// Node 18+ (global fetch). No dependencies, no API key.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(HERE, '..');
const MODEL_VERSION = 'radar-2';
const DEFILLAMA_URL = 'https://api.llama.fi/protocols';
const FLOOR_USD = 50_000_000; // watchlist floor: TVL >= $50M, no token
const EARLY_ROWS = 200;
const FETCH_TIMEOUT_MS = 60_000;

const MODEL = {
  growth_weight: 0.7,
  growth_floor: -40,
  growth_cap: 80,
  size_exponent: -0.1,
  size_reference_usd: 50_000_000,
  size_floor: 0.55,
  size_cap: 1.15,
  chain_bonus: 0.02,
  chain_bonus_max: 4,
  category_fallback: 0.22,
  category_floor: 0.08,
  category_cap: 0.5,
  category_min_live: 3,
};

const DAY_MS = 86_400_000;
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

// Plausibility filter — the one deliberate change from the snapshot
// version (radar-2 as shipped for make.fun). The snapshot version kept
// bridges and wrapped assets out of the top of the board with a
// hand-picked 40-slug watchlist: only watchlist slugs could rank at
// TVL >= $50M, so Coinbase Bridge / WBTC / Binance Bitcoin never
// reached the top even though their TVL is the largest. A live skill
// cannot rely on a hand-picked list from November 2026 — it would go
// stale, which is exactly what buyers object to — so the same intent
// is expressed here as a public, deterministic rule instead:
//   - infrastructure that (almost) never launches a token is out:
//     bridges (Bridge / Canonical Bridge / Cross Chain Bridge) and
//     wrapped-BTC products (Anchor BTC / Decentralized BTC / Restaked
//     BTC). WBTC, USDT0 and the chain bridges are the classic cases.
//   - exchange-operated products are out: a name starting with a
//     centralised-exchange brand (Binance staked ETH, Coinbase Wrapped
//     Staked ETH, ...) is the exchange's own product, not an
//     independent protocol that could launch a token.
// Everything else is scored exactly as in model.ts. The rule is stated
// in SKILL.md and README.md so a buyer can see it and argue with it.
const EXCLUDED_CATEGORIES = new Set([
  'CEX',
  'Bridge',
  'Canonical Bridge',
  'Cross Chain Bridge',
  'Anchor BTC',
  'Decentralized BTC',
  'Restaked BTC',
]);
const EXCHANGE_BRANDS =
  /^(binance|coinbase|kraken|okx|bybit|bitget|gemini|bitstamp|htx|kucoin|crypto\.com|deribit|robinhood|bitfinex|upbit)\b/i;

function fail(message) {
  process.stderr.write(`fetch-rank: ERROR: ${message}\n`);
  process.exit(1);
}

function flagValue(argv, flag, fallback) {
  const prefix = `--${flag}=`;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === `--${flag}` && argv[i + 1] !== undefined) return argv[i + 1];
    if (argv[i].startsWith(prefix)) return argv[i].slice(prefix.length);
  }
  return fallback;
}

function finite(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function median(values) {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function ageDays(asOf, listedAt) {
  if (!listedAt) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

// DefiLlama's live API uses "-" for "no token symbol" and unix seconds
// for listedAt; the snapshot used null and a YYYY-MM-DD date. Normalise
// to the snapshot shape so the scoring below is identical.
function normalise(raw) {
  const symbol =
    typeof raw.symbol === 'string' && raw.symbol !== '-' && raw.symbol !== ''
      ? raw.symbol
      : null;
  const listedAt =
    typeof raw.listedAt === 'number' && Number.isFinite(raw.listedAt)
      ? new Date(raw.listedAt * 1000).toISOString().slice(0, 10)
      : null;
  return {
    slug: raw.slug,
    name: raw.name,
    category: typeof raw.category === 'string' ? raw.category : null,
    chains: Array.isArray(raw.chains) ? raw.chains.filter((c) => typeof c === 'string') : [],
    tvl_usd: finite(raw.tvl, 0),
    change_7d: finite(raw.change_7d, null),
    mcap_usd: finite(raw.mcap, null),
    listed_at: listedAt,
    gecko_id: typeof raw.gecko_id === 'string' ? raw.gecko_id : null,
    symbol,
  };
}

function isPreToken(p) {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

function isRankable(p) {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

/** A protocol that could plausibly launch a token (see the filter above). */
function isPlausibleLaunch(p) {
  return isRankable(p) && !EXCLUDED_CATEGORIES.has(p.category) && !EXCHANGE_BRANDS.test(p.name);
}

function categoryMultiples(protocols) {
  const byCat = new Map();
  for (const p of protocols) {
    if (isPreToken(p) || p.category === null || p.category === 'CEX') continue;
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const list = byCat.get(p.category) ?? [];
    list.push(p.mcap_usd / p.tvl_usd);
    byCat.set(p.category, list);
  }
  const out = {};
  for (const [cat, ratios] of [...byCat.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (ratios.length < MODEL.category_min_live) continue;
    const med = median(ratios);
    if (med === null) continue;
    out[cat] = Math.round(Math.min(MODEL.category_cap, Math.max(MODEL.category_floor, med)) * 1000) / 1000;
  }
  return out;
}

function sizeMultiplier(tvlUsd) {
  const raw = Math.pow(Math.max(tvlUsd, 1) / MODEL.size_reference_usd, MODEL.size_exponent);
  return Math.round(Math.min(MODEL.size_cap, Math.max(MODEL.size_floor, raw)) * 10000) / 10000;
}

function maturityMultiplier(age) {
  if (age === null) return 0.8;
  if (age < 90) return Math.round((0.55 + (age / 90) * 0.15) * 10000) / 10000;
  if (age <= 730) return Math.round((0.7 + ((age - 90) / 640) * 0.3) * 10000) / 10000;
  if (age <= 1460) return Math.round((1.0 - ((age - 730) / 730) * 0.15) * 10000) / 10000;
  return 0.85;
}

function chainMultiplier(chains) {
  return Math.round((1 + Math.min(Math.max(chains.length - 1, 0), MODEL.chain_bonus_max) * MODEL.chain_bonus) * 10000) / 10000;
}

function impliedValue(p, asOf, multiples) {
  const age = ageDays(asOf, p.listed_at);
  const growthPct = Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, finite(p.change_7d, 0)));
  const growthMult = Math.round((1 + (growthPct / 100) * MODEL.growth_weight) * 10000) / 10000;
  const maturityMult = maturityMultiplier(age);
  const catMult = p.category !== null && multiples[p.category] !== undefined ? multiples[p.category] : MODEL.category_fallback;
  const sizeMult = sizeMultiplier(p.tvl_usd);
  const chainMult = chainMultiplier(p.chains);
  const implied = Math.max(1, Math.round(p.tvl_usd * catMult * sizeMult * growthMult * maturityMult * chainMult));
  return { implied, growthPct, growthMult, maturityMult, age, catMult, sizeMult, chainMult };
}

// --- farm plan (same rules as model.ts: derived from category/chains/TVL/age, never hand-written per name) ---
function chainOf(p) {
  return p.chains.length > 0 ? p.chains[0] : 'its main chain';
}
function capitalFor(p) {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}
function holdDaysFor(age) {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}
function actionFor(p, capital, chain) {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}
function weeklyActionFor(p) {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp')) return 'Borrow a small amount against the supply once, then repay it, so the position shows both sides.';
  if (c.includes('dex') || c.includes('yield')) return 'Swap a small amount through the main pool each week so the wallet shows repeated use.';
  if (c.includes('bridge')) return 'Bridge a small amount back or to a second chain each week so the wallet shows repeated use.';
  if (c.includes('staking') || c.includes('restak')) return 'Claim or restake the staking rewards once a week so the wallet shows repeated use.';
  if (c.includes('perpetual') || c.includes('derivative')) return 'Open and close one small hedge each week so the wallet shows repeated use.';
  if (c.includes('curator') || c.includes('allocator')) return 'Check the vault allocation once a week and rebalance only if the vault itself prompts it.';
  if (c.includes('prediction')) return 'Place one small market position each week so the wallet shows repeated use.';
  return 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.';
}
function farmSteps(p, age) {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const steps = [
    { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: actionFor(p, capital, chain), cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`, time: '15 minutes to set up' },
    { text: weeklyActionFor(p), cost: 'about $2 of gas a week', time: '10 minutes a week' },
    { text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
    { text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`, cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
    { text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.`, cost: 'nothing but the log', time: '5 minutes' },
  ];
  return steps.map((s) => {
    let t = `${s.text} Cost: ${s.cost}. Time: ${s.time}.`;
    if (t.length > 600) t = `${t.slice(0, 596)}...`;
    if (t.length < 20) t = `${t} Hold the position and check the protocol's own page.`;
    return t;
  });
}

async function fetchLive() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(DEFILLAMA_URL, { signal: controller.signal, headers: { accept: 'application/json' } });
  } catch (err) {
    clearTimeout(timer);
    fail(`could not reach ${DEFILLAMA_URL} (${err.message}). No stale data was used; fix the network and run again.`);
  }
  clearTimeout(timer);
  if (!res.ok) {
    fail(`${DEFILLAMA_URL} returned HTTP ${res.status}. No stale data was used; try again later.`);
  }
  let raw;
  try {
    raw = await res.json();
  } catch {
    fail(`${DEFILLAMA_URL} did not return valid JSON. No stale data was used; try again later.`);
  }
  if (!Array.isArray(raw) || raw.length === 0) {
    fail(`${DEFILLAMA_URL} returned an empty protocol list. No stale data was used; try again later.`);
  }
  return raw;
}

function buildBoard(protocols, asOf) {
  const multiples = categoryMultiples(protocols);
  const bySlug = new Map(protocols.map((p) => [p.slug, p]));
  // Watchlist is dynamic, not a fixed list: every plausible-launch
  // pre-token protocol with TVL >= $50M (the same floor the snapshot
  // version used, which gave 40 names then; the live count differs
  // because the market moved).
  const watchlist = protocols
    .filter((p) => isPlausibleLaunch(p) && p.tvl_usd >= FLOOR_USD)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  const chosen = new Map(watchlist.map((p) => [p.slug, p]));
  const early = protocols
    .filter((p) => !chosen.has(p.slug) && isPlausibleLaunch(p) && p.tvl_usd < FLOOR_USD && p.tvl_usd > 0)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({ p, ...impliedValue(p, asOf, multiples) }));
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const board = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      base_multiple: s.catMult,
      growth_pct: s.growthPct,
      growth_multiplier: s.growthMult,
      maturity_multiplier: s.maturityMult,
      age_days: s.age,
      size_multiplier: s.sizeMult,
      chain_multiplier: s.chainMult,
    },
    farm_steps: farmSteps(s.p, s.age),
  }));
  return { board, watchlistSize: watchlist.length, earlySize: early.length, categoryMultiples: multiples };
}

function money(n) {
  return n >= 1_000_000_000 ? `$${(n / 1_000_000_000).toFixed(2)}B` : `$${(n / 1_000_000).toFixed(1)}M`;
}

async function run() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(
      [
        'token radar (live) — fetch current DefiLlama data and rank pre-token protocols',
        '',
        'usage: node scripts/fetch-rank.mjs [--output <dir>] [--input <protocols.json>]',
        '',
        '  --output  output directory (default: out/ in the package root)',
        '  --input   DefiLlama /protocols JSON fetched this run (e.g. via an',
        '            Agensi HTTP tool); otherwise the script fetches it live.',
        '',
        'Writes board.json and top10.md into the output directory.',
        'If the live fetch fails, it exits non-zero and writes nothing —',
        'it never falls back to a stored snapshot.',
        '',
      ].join('\n'),
    );
    return;
  }

  const outDir = flagValue(argv, 'output', join(ROOT, 'out'));
  const inputPath = flagValue(argv, 'input', null);

  let raw;
  let fetchedAt;
  if (inputPath) {
    try {
      raw = JSON.parse(readFileSync(inputPath, 'utf8'));
    } catch (err) {
      fail(`could not read --input file ${inputPath} (${err.message}).`);
    }
    fetchedAt = new Date().toISOString();
    if (!Array.isArray(raw) || raw.length === 0) fail(`--input file ${inputPath} has no protocols.`);
  } else {
    raw = await fetchLive();
    fetchedAt = new Date().toISOString();
  }

  const asOf = fetchedAt.slice(0, 10);
  const protocols = raw
    .filter((r) => r && typeof r.slug === 'string' && typeof r.name === 'string')
    .map(normalise)
    .filter((p) => p.tvl_usd > 0);
  if (protocols.length === 0) fail('no usable protocols in the DefiLlama response.');

  const { board, watchlistSize, earlySize } = buildBoard(protocols, asOf);
  if (board.length === 0) fail('no pre-token protocols could be ranked from the live data.');

  // Sanity: board must be sorted, ranks 1..n, no duplicate slugs, 6 farm steps each.
  const seen = new Set();
  for (let i = 0; i < board.length; i++) {
    const row = board[i];
    if (row.rank !== i + 1) fail(`board rank ${i + 1} is ${row.rank}.`);
    if (i > 0 && row.implied_value_usd > board[i - 1].implied_value_usd) fail(`row ${i + 1} outranks row ${i}; board is not sorted.`);
    if (seen.has(row.slug)) fail(`duplicate slug ${row.slug} on the board.`);
    seen.add(row.slug);
    if (row.farm_steps.length !== 6) fail(`${row.slug} has ${row.farm_steps.length} farm steps, not 6.`);
  }

  mkdirSync(outDir, { recursive: true });
  const boardPath = join(outDir, 'board.json');
  const top10Path = join(outDir, 'top10.md');
  writeFileSync(
    boardPath,
    `${JSON.stringify({ model: MODEL_VERSION, source: DEFILLAMA_URL, fetched_at: fetchedAt, as_of: asOf, protocols_fetched: raw.length, watchlist_size: watchlistSize, early_size: earlySize, rows: board }, null, 2)}\n`,
  );
  const top = board.slice(0, 10);
  const widest = Math.max(...top.map((r) => r.name.length));
  const lines = [
    `# Token Radar — top 10 pre-token protocols (live, model ${MODEL_VERSION})`,
    '',
    `Fetched: ${fetchedAt} from ${DEFILLAMA_URL}`,
    `Ranked rows: ${board.length} (${watchlistSize} watchlist at TVL >= $50M + ${earlySize} early)`,
    '',
    '| Rank | Protocol | Category | TVL | 7d | Implied launch value |',
    '| --- | --- | --- | --- | --- | --- |',
    ...top.map(
      (r) =>
        `| ${r.rank} | ${r.name} | ${r.category ?? '-'} | ${money(r.tvl_usd)} | ${r.change_7d === null ? '-' : `${r.change_7d.toFixed(1)}%`} | ${money(r.implied_value_usd)} |`,
    ),
    '',
    'Implied launch value is a model estimate, not a price prediction. Already-launched tokens are excluded.',
    '',
  ];
  writeFileSync(top10Path, lines.join('\n'));

  const summary = [
    `token radar (${MODEL_VERSION}) live run`,
    `  fetched_at: ${fetchedAt}`,
    `  protocols fetched: ${raw.length}`,
    `  rows ranked: ${board.length} (${watchlistSize} watchlist + ${earlySize} early)`,
    '  top 3 by implied value:',
    ...board.slice(0, 3).map((r) => `    ${r.rank}. ${r.name.padEnd(widest)}  TVL ${money(r.tvl_usd).padStart(9)}  implied ${money(r.implied_value_usd).padStart(9)}`),
    `  wrote ${boardPath} and ${top10Path}`,
  ];
  process.stdout.write(`${summary.join('\n')}\n`);
}

run();

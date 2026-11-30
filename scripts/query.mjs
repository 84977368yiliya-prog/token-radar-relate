#!/usr/bin/env node
// Token Radar Relate — query CLI.
//
// The three signature queries from queries.cypher, as plain commands.
// Reads the local Relate store read-only; never writes to it.
//
// Usage:
//   node scripts/query.mjs top10 [--store data/relate-store]
//   node scripts/query.mjs neighbours [name] [--store ...]
//   node scripts/query.mjs why [name] [--store ...]
//   node scripts/query.mjs --help
//
// `neighbours` and `why` take a protocol name (case-insensitive); both
// default to the #1 protocol (Veda on the 2026-11-30 board).
// Add --json to print raw JSON rows instead of a table.
// Node 18+. No dependencies. Requires the `relate` CLI: it is looked up
// in $RELATE_BIN, then ~/.local/bin/relate, then on PATH.

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(HERE, '..');

function fail(message) {
  process.stderr.write(`query: ERROR: ${message}\n`);
  process.exit(1);
}

function resolveRelate() {
  if (process.env.RELATE_BIN && existsSync(process.env.RELATE_BIN)) {
    return process.env.RELATE_BIN;
  }
  const local = join(homedir(), '.local', 'bin', 'relate');
  if (existsSync(local)) return local;
  return 'relate'; // on PATH; a clear error follows if it is not there
}

// Cypher string literal: single-quoted, backslash and quote escaped.
function lit(value) {
  return `'${String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

function flagValue(argv, flag, fallback) {
  const prefix = `--${flag}=`;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === `--${flag}` && argv[i + 1] !== undefined) return argv[i + 1];
    if (argv[i].startsWith(prefix)) return argv[i].slice(prefix.length);
  }
  return fallback;
}

function runQuery(relateBin, store, cypher) {
  let out;
  try {
    out = execFileSync(
      relateBin,
      ['--database', store, '--read-only', cypher],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
  } catch (err) {
    const hint =
      relateBin === 'relate'
        ? ' Is the Relate CLI installed? (curl -sSfL https://relatedb.ai/install.sh | bash)'
        : '';
    fail(`relate CLI failed (${err.message}).${hint}`);
  }
  const rows = [];
  for (const line of out.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      rows.push(JSON.parse(trimmed));
    } catch {
      fail(`could not parse relate output line: ${trimmed}`);
    }
  }
  return rows;
}

function moneyMillions(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '-';
  return `$${(value / 1e6).toFixed(1)}M`;
}

function pct(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '-';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1)}%`;
}

// Plain-text table: header, separator, rows, columns padded to content.
function table(headers, rows) {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => String(r[i] ?? '').length)),
  );
  const line = (cells) =>
    cells.map((c, i) => String(c ?? '').padEnd(widths[i])).join('  ').trimEnd();
  const out = [line(headers), widths.map((w) => '-'.repeat(w)).join('  ')];
  for (const r of rows) out.push(line(r));
  return out.join('\n');
}

function findProtocol(relateBin, store, name) {
  const rows = runQuery(
    relateBin,
    store,
    `MATCH (p:Protocol) WHERE toLower(p.name) = toLower(${lit(name)}) ` +
      'RETURN p.name AS name, p.rank AS rank',
  );
  return rows.length > 0 ? rows[0] : null;
}

function printUsage() {
  process.stdout.write(
    [
      'Token Radar Relate — query CLI (read-only, local store)',
      '',
      'Usage:',
      '  node scripts/query.mjs top10 [--store data/relate-store] [--json]',
      '  node scripts/query.mjs neighbours [name] [--store ...] [--json]',
      '  node scripts/query.mjs why [name] [--store ...] [--json]',
      '',
      'Commands:',
      '  top10        Top 10 pre-token protocols by implied launch value.',
      '  neighbours   Protocols that look like the named one (same category',
      '               + shared chains, i.e. RELATED_TO). Defaults to the #1',
      '               protocol. Only top-50 protocols have RELATED_TO edges.',
      '  why          Why the named protocol ranks where it does: category,',
      '               chains, TVL, 7d change, and the neighbours it shares',
      '               them with. Defaults to Veda.',
      '',
      'Options:',
      '  --store <path>  Relate store directory (default: data/relate-store).',
      '  --json          Print raw JSON rows instead of a formatted table.',
      '',
      'Build the store first: node scripts/fetch-rank.mjs --output out &&',
      'node scripts/build-graph.mjs (see README).',
      '',
    ].join('\n'),
  );
}

const argv = process.argv.slice(2);
const jsonOut = argv.includes('--json');
const store = flagValue(argv, 'store', join(ROOT, 'data', 'relate-store'));
// Positional args, skipping flag values (--store <path> and --flag=value).
const positional = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--store') {
    i++;
    continue;
  }
  if (a.startsWith('--')) continue;
  positional.push(a);
}
const command = positional[0];
const nameArg = positional[1];

if (!command || command === 'help' || command === '--help' || command === '-h') {
  printUsage();
  process.exit(0);
}
if (!['top10', 'neighbours', 'why'].includes(command)) {
  fail(`unknown command ${JSON.stringify(command)}. Run with --help.`);
}
if (!existsSync(store)) {
  fail(
    `store not found: ${store}. Build it first: ` +
      'node scripts/fetch-rank.mjs --output out && node scripts/build-graph.mjs',
  );
}

const relateBin = resolveRelate();

if (command === 'top10') {
  const rows = runQuery(
    relateBin,
    store,
    'MATCH (p:Protocol) RETURN p.rank AS rank, p.name AS protocol, ' +
      'p.category AS category, p.tvl_usd AS tvl_usd, p.change_7d AS change_7d, ' +
      'p.implied_value_usd AS implied_value_usd ' +
      'ORDER BY p.implied_value_usd DESC LIMIT 10',
  );
  if (jsonOut) {
    process.stdout.write(`${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
  } else {
    process.stdout.write(
      [
        'Top 10 pre-token protocols by implied launch value',
        table(
          ['Rank', 'Protocol', 'Category', 'TVL', '7d', 'Implied'],
          rows.map((r) => [
            r.rank,
            r.protocol,
            r.category,
            moneyMillions(r.tvl_usd),
            pct(r.change_7d),
            moneyMillions(r.implied_value_usd),
          ]),
        ),
        '',
      ].join('\n'),
    );
  }
  process.exit(0);
}

if (command === 'neighbours') {
  let target = nameArg;
  if (!target) {
    const top = runQuery(
      relateBin,
      store,
      'MATCH (p:Protocol) RETURN p.name AS name ORDER BY p.implied_value_usd DESC LIMIT 1',
    );
    target = top[0]?.name;
    if (!target) fail('the store has no protocols.');
  }
  const found = findProtocol(relateBin, store, target);
  if (!found) {
    fail(
      `no protocol named ${JSON.stringify(target)} in the store. ` +
        "Run 'node scripts/query.mjs top10' to see the ranked names.",
    );
  }
  const rows = runQuery(
    relateBin,
    store,
    `MATCH (top:Protocol {name: ${lit(found.name)}})-[r:RELATED_TO]-(other:Protocol) ` +
      'RETURN other.rank AS rank, other.name AS protocol, other.category AS category, ' +
      'r.shared_chains AS shared_chains, other.implied_value_usd AS implied_value_usd ' +
      'ORDER BY other.implied_value_usd DESC',
  );
  if (jsonOut) {
    process.stdout.write(`${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
  } else if (rows.length === 0) {
    process.stdout.write(
      [
        `${found.name} (#${found.rank}) has no RELATED_TO neighbours in the graph.`,
        'RELATED_TO edges only link two top-50 protocols that share a category',
        'and at least one chain — this protocol has no such peer.',
        '',
      ].join('\n'),
    );
  } else {
    process.stdout.write(
      [
        `Protocols that look like ${found.name} (#${found.rank}) — same category, shared chains`,
        table(
          ['Rank', 'Protocol', 'Category', 'Shared chains', 'Implied'],
          rows.map((r) => [
            r.rank,
            r.protocol,
            r.category,
            r.shared_chains,
            moneyMillions(r.implied_value_usd),
          ]),
        ),
        '',
      ].join('\n'),
    );
  }
  process.exit(0);
}

// why
let target = nameArg ?? 'Veda';
const found = findProtocol(relateBin, store, target);
if (!found) {
  fail(
    `no protocol named ${JSON.stringify(target)} in the store. ` +
      "Run 'node scripts/query.mjs top10' to see the ranked names.",
  );
}
const rows = runQuery(
  relateBin,
  store,
  `MATCH (p:Protocol {name: ${lit(found.name)}})-[:IN_CATEGORY]->(cat:Category), ` +
    '(p)-[:DEPLOYED_ON]->(ch:Chain) ' +
    'OPTIONAL MATCH (p)-[:RELATED_TO]-(n:Protocol) ' +
    'RETURN p.name AS protocol, p.implied_value_usd AS implied_value_usd, ' +
    'p.tvl_usd AS tvl_usd, p.change_7d AS change_7d, cat.name AS category, ' +
    'collect(DISTINCT ch.name) AS chains, collect(DISTINCT n.name) AS looks_like',
);
if (jsonOut) {
  process.stdout.write(`${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
} else {
  const r = rows[0];
  const chains = [...(r.chains ?? [])].sort();
  const neighbours = [...(r.looks_like ?? [])].filter(Boolean).sort();
  process.stdout.write(
    [
      `Why ${r.protocol} (#${found.rank}) ranks where it does`,
      `  Implied launch value: ${moneyMillions(r.implied_value_usd)}`,
      `  TVL: ${moneyMillions(r.tvl_usd)}  ·  7d change: ${pct(r.change_7d)}`,
      `  Category: ${r.category}`,
      `  Chains (${chains.length}): ${chains.join(', ') || '-'}`,
      `  Looks like (${neighbours.length}): ${neighbours.join(', ') || '-'}`,
      '',
      'The graph explanation, not a black-box score: it sits in a hot',
      'category, on many chains, surrounded by similar high-value neighbours.',
      '',
    ].join('\n'),
  );
}

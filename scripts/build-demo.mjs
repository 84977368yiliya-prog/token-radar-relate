#!/usr/bin/env node
// Token Radar Relate — demo front-end generator.
//
// Reads out/board.json (produced by scripts/fetch-rank.mjs) and writes
// index.html: a static demo page that opens directly in a browser with
// no server and no build step. Double-click it, or serve the repo root.
//
//   node scripts/fetch-rank.mjs --output out   # refresh the board first
//   node scripts/build-demo.mjs                # regenerate index.html
//
// The page shows the Top 10 table, the three signature queries (with
// their Cypher and the answer on the current board), and the query
// screenshots in screenshots/. All numbers on the page come from the
// board — nothing is hand-typed, so a re-fetch never leaves the page
// showing stale figures. Node 18+. No dependencies.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(HERE, '..');
const RELATED_TOP_N = 50;

function fail(message) {
  process.stderr.write(`build-demo: ERROR: ${message}\n`);
  process.exit(1);
}

function esc(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// $1.47B / $550.7M, matching out/top10.md.
function money(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '-';
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  return `$${value.toFixed(0)}`;
}

function pct(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '-';
  const sign = value > 0 ? '+' : '';
  return `${sign}${value.toFixed(1)}%`;
}

let board;
try {
  board = JSON.parse(readFileSync(join(ROOT, 'out', 'board.json'), 'utf8'));
} catch (err) {
  fail(`could not read out/board.json (${err.message}). Run scripts/fetch-rank.mjs first.`);
}
const rows = board.rows;
if (!Array.isArray(rows) || rows.length === 0) fail('out/board.json has no rows.');

const top10 = rows.slice(0, 10);
const top1 = rows[0];

// Neighbours of #1, same RELATED_TO rule as scripts/build-graph.mjs:
// top-50, same category, at least one shared chain.
const neighbours = rows
  .slice(0, RELATED_TOP_N)
  .filter((r) => r.name !== top1.name && r.category === top1.category)
  .map((r) => ({
    ...r,
    shared: (r.chains ?? []).filter((c) => (top1.chains ?? []).includes(c)).length,
  }))
  .filter((r) => r.shared > 0)
  .sort((a, b) => b.implied_value_usd - a.implied_value_usd);

const fetchedDate = new Date(board.fetched_at).toISOString().slice(0, 10);
const chainsSorted = [...(top1.chains ?? [])].sort();

const top10Rows = top10
  .map(
    (r) => `            <tr>
              <td>${r.rank}</td>
              <td><strong>${esc(r.name)}</strong></td>
              <td>${esc(r.category ?? 'Unknown')}</td>
              <td class="num">${money(r.tvl_usd)}</td>
              <td class="num">${pct(r.change_7d)}</td>
              <td class="num"><strong>${money(r.implied_value_usd)}</strong></td>
            </tr>`,
  )
  .join('\n');

const neighbourRows = neighbours
  .map(
    (r) => `            <tr>
              <td>${r.rank}</td>
              <td><strong>${esc(r.name)}</strong></td>
              <td>${esc(r.category)}</td>
              <td class="num">${r.shared}</td>
              <td class="num"><strong>${money(r.implied_value_usd)}</strong></td>
            </tr>`,
  )
  .join('\n');

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Token Radar Relate — demo</title>
<style>
  :root { color-scheme: light dark; }
  body { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; margin: 0 auto; max-width: 960px; padding: 24px 16px 48px; line-height: 1.55; }
  h1 { font-size: 1.7em; margin-bottom: 0; }
  h2 { margin-top: 40px; border-bottom: 1px solid #8884; padding-bottom: 6px; }
  h3 { margin-top: 28px; }
  .sub { color: #888; margin-top: 4px; }
  table { border-collapse: collapse; width: 100%; margin: 12px 0; }
  th, td { border-bottom: 1px solid #8884; padding: 7px 10px; text-align: left; }
  th { font-size: 0.85em; text-transform: uppercase; letter-spacing: 0.04em; color: #888; }
  td.num, th.num { text-align: right; font-variant-numeric: tabular-nums; }
  tr td:first-child { font-variant-numeric: tabular-nums; }
  pre { background: #8882; padding: 14px; overflow-x: auto; border-radius: 8px; font-size: 0.85em; line-height: 1.5; }
  code { font-family: ui-monospace, "SF Mono", Menlo, Consolas, monospace; }
  .card { border: 1px solid #8884; border-radius: 10px; padding: 16px 18px; margin: 18px 0; }
  .answer { background: #8881; border-radius: 8px; padding: 12px 14px; margin: 12px 0; }
  img.shot { width: 100%; border: 1px solid #8884; border-radius: 8px; margin: 8px 0; }
  .fact { margin: 4px 0; }
  .fact b { display: inline-block; min-width: 170px; }
  footer { margin-top: 44px; color: #888; font-size: 0.9em; }
  a { color: inherit; }
</style>
</head>
<body>
  <h1>Token Radar Relate</h1>
  <p class="sub">Which token-less DeFi protocols are most likely to launch a token next — answered by a graph, not a flat list.</p>
  <p>Live DefiLlama data, model radar-2. Board fetched ${fetchedDate} (${rows.length} pre-token protocols ranked). The board is loaded into a <a href="https://relatedb.ai">Relate</a> embedded graph database: a protocol's rank is explained by where it sits — its category peers, its chains, and the neighbours it shares them with.</p>

  <h2>Top 10 by implied launch value</h2>
  <table>
    <thead>
      <tr><th>Rank</th><th>Protocol</th><th>Category</th><th class="num">TVL</th><th class="num">7d</th><th class="num">Implied</th></tr>
    </thead>
    <tbody>
${top10Rows}
    </tbody>
  </table>
  <p class="sub">Implied launch value is a model estimate, not a price prediction. Bridges, wrapped-BTC products and exchange-operated products are excluded — infrastructure that almost never launches a token.</p>
  <img class="shot" src="screenshots/query-1-top10.png" alt="Top 10 query result">

  <h2>The three signature queries</h2>
  <p>Run them read-only against the store with the Relate CLI, or with the query CLI: <code>node scripts/query.mjs top10</code>, <code>node scripts/query.mjs neighbours ${esc(top1.name)}</code>, <code>node scripts/query.mjs why ${esc(top1.name)}</code>. Full queries with notes: <code>queries.cypher</code>.</p>

  <div class="card">
    <h3>1. Top 10 — which pre-token protocols are most likely to launch next?</h3>
    <pre><code>MATCH (p:Protocol)
RETURN p.rank AS rank, p.name AS protocol, p.category AS category,
       round(p.tvl_usd / 1000000.0, 1) AS tvl_usd_m,
       round(p.implied_value_usd / 1000000.0, 1) AS implied_value_usd_m
ORDER BY p.implied_value_usd DESC
LIMIT 10;</code></pre>
    <div class="answer">On the ${fetchedDate} board: <strong>${esc(top1.name)}</strong> leads at ${money(top1.implied_value_usd)} implied, ahead of ${esc(top10[1].name)} (${money(top10[1].implied_value_usd)}) and ${esc(top10[2].name)} (${money(top10[2].implied_value_usd)}).</div>
  </div>

  <div class="card">
    <h3>2. Who looks like the leader?</h3>
    <p>Protocols that share a category <em>and</em> at least one chain with the #1 protocol — the <code>RELATED_TO</code> edge. Same neighbourhood, same launch window. <code>shared_chains</code> is how many chains they have in common: the strength of the resemblance.</p>
    <pre><code>MATCH (top:Protocol {rank: 1})-[r:RELATED_TO]-(other:Protocol)
RETURN other.rank AS rank, other.name AS protocol,
       other.category AS category, r.shared_chains AS shared_chains,
       round(other.implied_value_usd / 1000000.0, 1) AS implied_value_usd_m
ORDER BY other.implied_value_usd DESC;</code></pre>
    <table>
      <thead>
        <tr><th>Rank</th><th>Protocol</th><th>Category</th><th class="num">Shared chains</th><th class="num">Implied</th></tr>
      </thead>
      <tbody>
${neighbourRows}
      </tbody>
    </table>
    <img class="shot" src="screenshots/query-2-neighbours.png" alt="Neighbours of the #1 protocol">
  </div>

  <div class="card">
    <h3>3. Why is ${esc(top1.name)} #1?</h3>
    <p>The graph explanation, not a black-box score: its category, its chains, and the neighbours it shares them with.</p>
    <pre><code>MATCH (p:Protocol {name: '${esc(top1.name)}'})-[:IN_CATEGORY]-&gt;(cat:Category),
      (p)-[:DEPLOYED_ON]-&gt;(ch:Chain)
OPTIONAL MATCH (p)-[:RELATED_TO]-(n:Protocol)
RETURN p.name AS protocol,
       round(p.implied_value_usd / 1000000.0, 1) AS implied_value_usd_m,
       round(p.tvl_usd / 1000000.0, 1) AS tvl_usd_m,
       round(p.change_7d, 1) AS change_7d_pct, cat.name AS category,
       collect(DISTINCT ch.name) AS chains,
       collect(DISTINCT n.name) AS looks_like;</code></pre>
    <div class="answer">
      <p class="fact"><b>Implied launch value</b> ${money(top1.implied_value_usd)}</p>
      <p class="fact"><b>TVL</b> ${money(top1.tvl_usd)} &nbsp;·&nbsp; <b>7d change</b> ${pct(top1.change_7d)}</p>
      <p class="fact"><b>Category</b> ${esc(top1.category)}</p>
      <p class="fact"><b>Chains (${chainsSorted.length})</b> ${chainsSorted.map(esc).join(', ')}</p>
      <p class="fact"><b>Looks like (${neighbours.length})</b> ${neighbours.map((r) => esc(r.name)).join(', ')}</p>
    </div>
    <img class="shot" src="screenshots/query-3-why-veda.png" alt="Why ${esc(top1.name)} is #1">
  </div>

  <h2>Reproduce it</h2>
  <pre><code>node scripts/fetch-rank.mjs --output out   # live DefiLlama fetch -&gt; out/board.json
node scripts/build-graph.mjs               # board -&gt; data/relate-store
node scripts/query.mjs top10               # the query CLI (read-only)
node scripts/build-demo.mjs                # regenerate this page</code></pre>
  <p>Node 18+, no dependencies, no API key. The store is rebuilt from a live fetch — never a frozen snapshot. Backer (investor) nodes are deliberately absent: DefiLlama's public API carries no investor data, and this project invents no data.</p>

  <footer>
    Built for the <strong>Relate by Neo4j hackathon</strong> (Dec 2026). New project started 2026-11-30; submission deadline 2026-12-11 18:00 PST. The radar-2 ranking script reuses the author's own token-radar code; the graph model, queries, CLI and this page are new for the hackathon. See README.md for the full disclosure.
  </footer>
</body>
</html>
`;

writeFileSync(join(ROOT, 'index.html'), `${html}\n`);
process.stdout.write(
  [
    'token radar relate — demo page generated',
    `  board: ${rows.length} rows, fetched ${board.fetched_at}`,
    `  top protocol: ${top1.name} (${money(top1.implied_value_usd)} implied)`,
    `  neighbours of #1: ${neighbours.length}`,
    '  page: index.html (open directly in a browser, no server needed)',
    '',
  ].join('\n'),
);

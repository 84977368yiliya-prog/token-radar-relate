# Token Radar Relate

**Which token-less DeFi protocols are most likely to launch a token next — answered by a graph, not a flat list.**

Token Radar Relate ranks pre-token protocols by implied launch value (model radar-2, live DefiLlama data) and loads the whole board into a [Relate](https://relatedb.ai) embedded graph database. The graph is the point: a protocol's rank is explained by where it sits — its category peers, its chains, and the neighbours it shares them with.

Built for the **Relate by Neo4j hackathon** (Dec 2026). New project started 2026-11-30; submission deadline 2026-12-11 18:00 PST.

## The graph

```
(:Protocol {slug, name, category, tvl_usd, change_7d,
            implied_value_usd, rank, age_days, listed_at})
  -[:DEPLOYED_ON]-> (:Chain {name})
  -[:IN_CATEGORY]-> (:Category {name})
  -[:HAS_TOKEN_STATUS]-> (:TokenStatus {status: 'pre-token'})
  -[:RELATED_TO {shared_chains, same_category}]-> (:Protocol)
```

- **RELATED_TO** links two top-50 protocols that share a category **and** at least one chain — the "looks like" signal. Protocols operating in the same place tend to launch (or not) together.
- **Backer nodes are deliberately absent.** DefiLlama's public `/protocols` response carries no investor data, and this project invents no data. The schema reserves `(:Backer)-[:BACKED_BY]->(:Protocol)` for a future run with a public investor source; until then the edge type exists in the docs only, never as fabricated rows.
- The store (`data/relate-store`, 262 protocols, 127 chains, 423 nodes, 1,331 relationships) is generated from a live fetch on 2026-11-30. The binary data files are not committed; build the store with the two commands below — it is never a frozen snapshot.

## Inspect the graph

```sh
node scripts/fetch-rank.mjs --output out   # live DefiLlama fetch -> out/board.json
node scripts/build-graph.mjs               # board -> data/relate-store
```

Install the Relate CLI once: `curl -sSfL https://relatedb.ai/install.sh | bash`

```sh
# 1. Top 10 by implied launch value — which pre-token protocols are
#    most likely to launch next? (amounts in $ million)
relate --database data/relate-store --read-only \
  "MATCH (p:Protocol) RETURN p.rank AS rank, p.name AS protocol, p.category AS category, round(p.tvl_usd / 1000000.0, 1) AS tvl_usd_m, round(p.implied_value_usd / 1000000.0, 1) AS implied_value_usd_m ORDER BY p.implied_value_usd DESC LIMIT 10"

# 2. "Who looks like the leader?" — neighbours of the #1 protocol.
#    shared_chains is how many chains they have in common.
relate --database data/relate-store --read-only \
  "MATCH (top:Protocol {rank: 1})-[r:RELATED_TO]-(other:Protocol) RETURN other.rank AS rank, other.name AS protocol, other.category AS category, r.shared_chains AS shared_chains, round(other.implied_value_usd / 1000000.0, 1) AS implied_value_usd_m ORDER BY other.implied_value_usd DESC"

# 3. Why is Veda #1? — the graph explanation, not a black-box score:
#    its category, its chains, and the neighbours it shares them with.
relate --database data/relate-store --read-only \
  "MATCH (p:Protocol {name: 'Veda'})-[:IN_CATEGORY]->(cat:Category), (p)-[:DEPLOYED_ON]->(ch:Chain) OPTIONAL MATCH (p)-[:RELATED_TO]-(n:Protocol) RETURN p.name AS protocol, round(p.implied_value_usd / 1000000.0, 1) AS implied_value_usd_m, round(p.tvl_usd / 1000000.0, 1) AS tvl_usd_m, round(p.change_7d, 1) AS change_7d_pct, cat.name AS category, collect(DISTINCT ch.name) AS chains, collect(DISTINCT n.name) AS looks_like"
```

All three queries (plus notes) also live in `queries.cypher`. Add `--markdown` for a readable table. Results on the 2026-11-30 fetch: #1 Veda ($550.7M implied, $1,467.3M TVL, +1.9% 7d, Onchain Capital Allocator, 13 chains); its neighbours are Upshift, Mellow Core, Lagoon, IPOR Fusion and Solv Strategies. Screenshots: `screenshots/query-1-top10.png`, `screenshots/query-2-neighbours.png`, `screenshots/query-3-why-veda.png`.

## Query CLI

The same three queries as plain commands — no Cypher to type. Read-only against the local store; `--json` prints raw JSON rows instead of a table. A name argument is case-insensitive; `neighbours` and `why` default to the #1 protocol.

```sh
node scripts/query.mjs top10
node scripts/query.mjs neighbours Veda
node scripts/query.mjs why Veda
node scripts/query.mjs --help
```

`neighbours` answers "who looks like this protocol?" (same category + shared chains, i.e. `RELATED_TO`); `why` answers "why does it rank here?" (category, chains, TVL, 7d change, neighbours). A protocol with no same-category peer in the top 50 has no `RELATED_TO` neighbours and the CLI says so instead of printing an empty table.

## Demo front-end

`index.html` is a static demo page — open it directly in a browser, no server, no build step. It shows the Top 10 table, the three signature queries (Cypher + the answer on the current board), and the query screenshots. It is generated from `out/board.json`, so every number on the page comes from the live fetch; regenerate it after refreshing the board:

```sh
node scripts/build-demo.mjs   # reads out/board.json -> writes index.html
```

## Rebuild from live data

Node 18+, no dependencies, no API key. The fetch fails loudly and writes nothing if DefiLlama is unreachable — stale data is never served.

```sh
node scripts/fetch-rank.mjs --output out   # live DefiLlama fetch -> out/board.json, out/top10.md
node scripts/build-graph.mjs               # board -> out/graph.cypher -> data/relate-store
```

`build-graph.mjs` wipes and rebuilds the store, so re-runs never double rows. Verify with the read-only queries above.

## The model (radar-2)

`implied = TVL × category multiple × size dampening × growth × maturity × chain breadth`, where the category multiple is the median market-cap/TVL of live protocols in the same category, computed from the same live fetch. Details: `scripts/fetch-rank.mjs` (header comment) and the top-10 table in `out/top10.md`.

Public plausibility rules (no hand-picked watchlist): bridges, wrapped-BTC products and exchange-operated products are excluded — infrastructure that almost never launches a token. Everything else is scored by the same formula; no protocol name is special-cased.

## Reused code (disclosure, as the hackathon rules require)

This project started 2026-11-30. It reuses the author's own earlier code:

- `scripts/fetch-rank.mjs` — the live-data ranking script from the author's token-radar skill package (radar-2 scoring + DefiLlama fetch, zero dependencies). Unchanged except the header.
- The radar-2 scoring rules themselves, from the author's token-radar-01 make.fun entry.

Everything else is new for this hackathon: the graph model, `scripts/build-graph.mjs`, the Relate store, the queries, the README, and (to come) the demo video. No snapshot data is bundled.

## Status

- [x] Day 1 (2026-11-30): Relate CLI quickstart verified; live fetch + ranking ported; graph built and queryable read-only
- [x] Day 2 (2026-11-30): GitHub repo public + topic `relate`; 15 text files pushed (binary store data files excluded — rebuild with the two commands above)
- [x] Day 3–4 (2026-11-30): three signature queries polished and re-verified read-only (same top 10 as Day 1); screenshots in `screenshots/`
- [x] Day 5–6 (2026-11-30): query CLI + demo front-end
- [ ] Day 7：README 终稿

## License

MIT. Relate itself is Apache-2.0 (© Neo4j / relatedb).

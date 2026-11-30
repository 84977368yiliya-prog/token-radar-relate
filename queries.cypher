// Token Radar Relate — the three signature queries.
// Run read-only against the store built by scripts/build-graph.mjs:
//   relate --database data/relate-store --read-only "<query>"
// Add --markdown for a readable table (used for the screenshots in
// screenshots/). All amounts below are in $ million, rounded to 1 decimal.
// Data: live DefiLlama fetch, 2026-11-30 (262 protocols ranked).

// ── 1. Top 10 by implied launch value ──────────────────────────────
// 回答的问题：哪些没发币的协议最可能发币？
// The flat ranking, read from the graph: implied launch value =
// TVL x category multiple x size dampening x growth x maturity x
// chain breadth (model radar-2, see scripts/fetch-rank.mjs).
MATCH (p:Protocol)
RETURN p.rank AS rank, p.name AS protocol, p.category AS category,
       round(p.tvl_usd / 1000000.0, 1) AS tvl_usd_m,
       round(p.implied_value_usd / 1000000.0, 1) AS implied_value_usd_m
ORDER BY p.implied_value_usd DESC
LIMIT 10;

// ── 2. "Who looks like the leader?" ────────────────────────────────
// 回答的问题：谁跟第一名最像？
// Protocols that share a category AND at least one chain with the #1
// protocol. Same neighbourhood, same launch window. shared_chains is
// how many chains they have in common — the strength of the resemblance.
MATCH (top:Protocol {rank: 1})-[r:RELATED_TO]-(other:Protocol)
RETURN other.rank AS rank, other.name AS protocol, other.category AS category,
       r.shared_chains AS shared_chains,
       round(other.implied_value_usd / 1000000.0, 1) AS implied_value_usd_m
ORDER BY other.implied_value_usd DESC;

// ── 3. Why is this protocol #1? ────────────────────────────────────
// 回答的问题：为什么是它排第一？
// The graph explanation, not a black-box score: its category peers,
// its chains, and the neighbours it shares them with. A protocol that
// sits in a hot category, on many chains, surrounded by similar
// high-value neighbours is the one most likely to launch next.
// (Replace 'Veda' with any protocol name.)
MATCH (p:Protocol {name: 'Veda'})-[:IN_CATEGORY]->(cat:Category),
      (p)-[:DEPLOYED_ON]->(ch:Chain)
OPTIONAL MATCH (p)-[:RELATED_TO]-(n:Protocol)
RETURN p.name AS protocol,
       round(p.implied_value_usd / 1000000.0, 1) AS implied_value_usd_m,
       round(p.tvl_usd / 1000000.0, 1) AS tvl_usd_m,
       round(p.change_7d, 1) AS change_7d_pct, cat.name AS category,
       collect(DISTINCT ch.name) AS chains,
       collect(DISTINCT n.name) AS looks_like;

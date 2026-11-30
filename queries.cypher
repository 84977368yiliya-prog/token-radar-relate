// Token Radar Relate — the three signature queries.
// Run read-only against the shipped store, no setup:
//   relate --database data/relate-store --read-only "<query>"
// (or paste them into `relate query --database data/relate-store --read-only`)

// 1. Top 10 by implied launch value — the flat ranking, from the graph.
MATCH (p:Protocol)
RETURN p.rank AS rank, p.name AS protocol, p.category AS category,
       p.tvl_usd AS tvl_usd, p.implied_value_usd AS implied_value_usd
ORDER BY p.implied_value_usd DESC
LIMIT 10;

// 2. "Who looks like the leader?" — protocols that share a category AND a
// chain with the #1 protocol. Same neighbourhood, same launch window.
MATCH (top:Protocol {rank: 1})-[:RELATED_TO]-(other:Protocol)
RETURN other.rank AS rank, other.name AS protocol, other.category AS category,
       other.implied_value_usd AS implied_value_usd
ORDER BY other.implied_value_usd DESC;

// 3. Why is this protocol #1? — the graph explanation, not a black-box
// score: its category peers, its chains, and the neighbours it shares
// them with. (Replace 'Veda' with any protocol name.)
MATCH (p:Protocol {name: 'Veda'})-[:IN_CATEGORY]->(cat:Category),
      (p)-[:DEPLOYED_ON]->(ch:Chain)
OPTIONAL MATCH (p)-[:RELATED_TO]-(n:Protocol)
RETURN p.name AS protocol, p.implied_value_usd AS implied_value_usd,
       cat.name AS category, collect(DISTINCT ch.name) AS chains,
       collect(DISTINCT n.name) AS looks_like;

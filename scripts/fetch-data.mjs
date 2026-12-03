// Launchpad Survival — real-data fetcher.
// Pulls ONLY from CoinGecko (no invented data).
// - If .coingecko-key exists (mode 600, NEVER committed), uses the PRO API
//   root https://pro-api.coingecko.com/api/v3 with header x-cg-pro-api-key.
//   The key is read at build time only and never written into any output file.
// - Without a key, falls back to the public demo API (api.coingecko.com/api/v3,
//   no key) and skips the onchain endpoints (they need a PRO key).
// Writes raw responses to data/raw/ and a processed snapshot to data/snapshot.json.
// Resumes: skips any endpoint whose raw file already exists and parses.
// Retries 429s (waits 65s, up to 3 tries).
// Run: node scripts/fetch-data.mjs

import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";

const KEY_FILE = new URL("../.coingecko-key", import.meta.url).pathname;
let API_KEY = "";
try {
  const raw = readFileSync(KEY_FILE, "utf8").trim();
  if (raw) API_KEY = raw;
} catch { /* no key file — demo mode */ }

const BASE = API_KEY
  ? "https://pro-api.coingecko.com/api/v3"
  : "https://api.coingecko.com/api/v3";
const HEADERS = API_KEY
  ? { accept: "application/json", "x-cg-pro-api-key": API_KEY }
  : { accept: "application/json" };
const PACE_MS = API_KEY ? 1000 : 4000;
console.log(`mode: ${API_KEY ? "PRO (key from .coingecko-key, never logged)" : "demo (keyless)"} — root ${BASE}`);

const OUT = new URL("../data/", import.meta.url).pathname;
const RAW = OUT + "raw/";
mkdirSync(RAW, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const LAUNCHPADS = [
  { id: "pump-fun", label: "Pump.fun" },
  { id: "letsbonk-fun-ecosystem", label: "BONK.fun" },
  { id: "believe-app-ecosystem", label: "Believe.app" },
  { id: "launchpad", label: "Launchpad platforms" },
  { id: "solana-meme-coins", label: "Solana Meme" },
  { id: "ai-agent-launchpad", label: "AI Agent Launchpad" },
  { id: "solana-ecosystem", label: "Solana Ecosystem (all)" },
];

// Stablecoin filter v3 (see README for the full rule).
const STABLE_IDS = new Set([
  "tether", "usd-coin", "dai", "ethena-usde", "first-digital-usd",
  "paypal-usd", "true-usd", "usdd", "frax", "susd", "liquity-usd",
  "gemini-dollar", "paxos-standard", "binance-usd", "terrausd",
  "usd-coin-wormhole", "tether-wormhole", "dai-wormhole",
]);
const STABLE_SYMBOLS = new Set(["usdt", "usdc", "dai", "usde", "fdusd", "pyusd", "tusd", "usdd", "frax", "susd", "lusd", "gusd", "usdp", "busd", "ustc", "usx", "auto", "usyc"]);
const PEG_WORDS = /usd|dollar|stable|treasury|cash|yield|fund|wrapped|vault|eur/i;
const isStable = (t) => {
  if (STABLE_IDS.has(t.id)) return true;
  if (STABLE_SYMBOLS.has((t.symbol || "").toLowerCase())) return true;
  const hay = `${t.id} ${t.name} ${t.symbol}`;
  if (/tokenized/i.test(hay)) return true;
  const p = t.current_price;
  if (p != null && p >= 0.90 && p <= 1.15 && PEG_WORDS.test(hay)) return true;
  return false;
};

const bucket = (v) => (v >= 100000 ? "thriving" : v >= 10000 ? "surviving" : v >= 100 ? "fading" : "dead");

const endpointsUsed = [];
async function get(path, outFile) {
  endpointsUsed.push("GET " + path.split("?")[0]);
  if (outFile && existsSync(RAW + outFile)) {
    try {
      const data = JSON.parse(readFileSync(RAW + outFile, "utf8"));
      console.log(`  (cached) ${outFile}`);
      return data;
    } catch { /* fall through and refetch */ }
  }
  for (let attempt = 1; attempt <= 4; attempt++) {
    const res = await fetch(BASE + path, { headers: HEADERS });
    if (res.ok) {
      const data = await res.json();
      if (outFile) writeFileSync(RAW + outFile, JSON.stringify(data, null, 2));
      await sleep(PACE_MS);
      return data;
    }
    if (res.status === 429 && attempt < 4) {
      console.log(`  429 on ${path} — waiting 65s (attempt ${attempt}/4)`);
      await sleep(65000);
      continue;
    }
    throw new Error(`${res.status} ${res.statusText} on ${path}`);
  }
}

// --- onchain (PRO only) ---
function processPool(p, included) {
  const a = p.attributes || {};
  const rel = p.relationships || {};
  const find = (kind) => {
    const r = rel[kind] && rel[kind].data;
    if (!r) return null;
    const hit = (included || []).find((x) => x.id === r.id && x.type === r.type);
    return hit ? hit.attributes || {} : { id: r.id };
  };
  const dex = find("dex");
  const base = find("base_token");
  const quote = find("quote_token");
  const num = (x) => (x == null ? null : Number(x));
  return {
    id: p.id,
    name: a.name,
    address: a.address,
    dex_id: dex.id || null,
    dex_name: dex.name || null,
    base_token: { address: base.address || null, symbol: base.symbol || null, name: base.name || null },
    quote_symbol: quote.symbol || null,
    pool_created_at: a.pool_created_at,
    fdv_usd: num(a.fdv_usd),
    market_cap_usd: num(a.market_cap_usd),
    reserve_usd: num(a.reserve_in_usd),
    volume_usd_h24: num(a.volume_usd && a.volume_usd.h24),
    volume_usd_h1: num(a.volume_usd && a.volume_usd.h1),
    volume_usd_m5: num(a.volume_usd && a.volume_usd.m5),
    tx_h24: a.transactions && a.transactions.h24 ? {
      buys: a.transactions.h24.buys, sells: a.transactions.h24.sells,
      buyers: a.transactions.h24.buyers, sellers: a.transactions.h24.sellers,
    } : null,
    price_change_h24: a.price_change_percentage ? num(a.price_change_percentage.h24) : null,
  };
}

const fetchedAt = new Date().toISOString();
const snapshot = {
  meta: {
    fetched_at_utc: fetchedAt,
    source: API_KEY
      ? "CoinGecko PRO API (pro-api.coingecko.com/api/v3, key used at build time only, never shipped)"
      : "CoinGecko public demo API (api.coingecko.com/api/v3, no API key)",
    endpoints: [],
    methodology:
      "Universe: top 250 tokens by market cap per CoinGecko category (GET /coins/markets, vs_currency=usd). " +
      "Stablecoins excluded (not launched tokens; filter v3 in README). " +
      "Alive = 24h trading volume >= $10,000 (real liquidity proxy). " +
      "Buckets: thriving >= $100k vol, surviving >= $10k, fading >= $100, dead < $100. " +
      "7d/30d retention: from GET /coins/{id}/market_chart?days=30 (top 5 tokens per launchpad by market cap); " +
      "retention = current price / price 7 (or 30) days ago; 'held' = retention >= 0.5. " +
      "New pools: GET /onchain/networks/solana/new_pools (PRO only), newest first. " +
      "Top pools: GET /onchain/networks/solana/pools?sort=h24_volume_usd_desc (PRO only).",
    launchpads: LAUNCHPADS,
  },
  launchpads: [],
  trending: null,
  categories: null,
  onchain: null,
};

console.log("fetching categories...");
snapshot.categories = await get("/coins/categories", "categories.json");
console.log("  categories:", snapshot.categories.length);

console.log("fetching trending...");
snapshot.trending = await get("/search/trending", "trending.json");
console.log("  trending coins:", snapshot.trending.coins.length);

for (const lp of LAUNCHPADS) {
  console.log(`fetching markets: ${lp.id} ...`);
  const markets = await get(
    `/coins/markets?vs_currency=usd&category=${lp.id}&order=market_cap_desc&per_page=250&page=1&sparkline=false&price_change_percentage=24h`,
    `markets-${lp.id}.json`
  );
  const tokens = markets.filter((t) => !isStable(t));
  const counts = { thriving: 0, surviving: 0, fading: 0, dead: 0 };
  let volSum = 0, mcapSum = 0;
  for (const t of tokens) {
    counts[bucket(t.total_volume || 0)]++;
    volSum += t.total_volume || 0;
    mcapSum += t.market_cap || 0;
  }
  const alive = counts.thriving + counts.surviving;
  const entry = {
    id: lp.id, label: lp.label,
    total_tokens: tokens.length,
    excluded_stablecoins: markets.length - tokens.length,
    counts, alive,
    survival_rate: tokens.length ? alive / tokens.length : 0,
    total_volume_24h: volSum,
    total_market_cap: mcapSum,
    tokens: tokens.map((t) => ({
      id: t.id, symbol: t.symbol, name: t.name, image: t.image,
      price: t.current_price, market_cap: t.market_cap, market_cap_rank: t.market_cap_rank,
      volume_24h: t.total_volume, change_24h: t.price_change_percentage_24h,
      ath: t.ath, ath_change_pct: t.ath_change_percentage, ath_date: t.ath_date,
      bucket: bucket(t.total_volume || 0),
    })),
    retention: null,
  };
  const top5 = entry.tokens.slice(0, 5);
  const rets = [];
  for (const t of top5) {
    try {
      const chart = await get(
        `/coins/${t.id}/market_chart?vs_currency=usd&days=30&interval=daily`,
        `chart-${t.id}.json`
      );
      const prices = chart.prices || [];
      if (prices.length >= 3) {
        const now = prices[prices.length - 1][1];
        const p30 = prices[0][1];
        const p7 = prices[Math.max(0, prices.length - 8)][1];
        rets.push({ id: t.id, symbol: t.symbol, retention_7d: p7 ? now / p7 : null, retention_30d: p30 ? now / p30 : null });
      }
    } catch (e) { console.log(`  chart failed for ${t.id}: ${e.message}`); }
  }
  const held7 = rets.filter((r) => r.retention_7d != null && r.retention_7d >= 0.5).length;
  const held30 = rets.filter((r) => r.retention_30d != null && r.retention_30d >= 0.5).length;
  const med = (arr) => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
  entry.retention = {
    sample_size: rets.length, tokens: rets,
    held_7d: held7, held_30d: held30,
    held_7d_rate: rets.length ? held7 / rets.length : 0,
    held_30d_rate: rets.length ? held30 / rets.length : 0,
    median_retention_7d: med(rets.map((r) => r.retention_7d).filter((x) => x != null)),
    median_retention_30d: med(rets.map((r) => r.retention_30d).filter((x) => x != null)),
  };
  console.log(`  ${lp.label}: ${tokens.length} tokens, alive ${alive} (${(entry.survival_rate * 100).toFixed(1)}%), retention sample ${rets.length}`);
  snapshot.launchpads.push(entry);
}

if (API_KEY) {
  console.log("fetching onchain: solana dexes...");
  const dexes = await get("/onchain/networks/solana/dexes", "onchain-dexes.json");
  console.log("fetching onchain: solana new pools (pages 1-3)...");
  const newPools = [];
  for (const page of [1, 2, 3]) {
    const res = await get(
      `/onchain/networks/solana/new_pools?include=dex,base_token,quote_token&page=${page}`,
      `onchain-new-pools-p${page}.json`
    );
    for (const p of res.data || []) newPools.push(processPool(p, res.included || []));
    console.log(`  page ${page}: ${res.data ? res.data.length : 0} pools`);
  }
  console.log("fetching onchain: solana top pools by 24h volume...");
  const top = await get(
    "/onchain/networks/solana/pools?sort=h24_volume_usd_desc&include=dex,base_token,quote_token&page=1",
    "onchain-top-pools.json"
  );
  const topPools = (top.data || []).map((p) => processPool(p, top.included || []));
  console.log(`  top pools: ${topPools.length}`);
  snapshot.onchain = {
    fetched_at_utc: fetchedAt,
    note: "PRO onchain data, fetched at build time with the key (never shipped). The public demo cannot call these endpoints keyless — the app shows this snapshot for the onchain sections.",
    dexes: (dexes.data || []).map((d) => ({ id: d.id, name: d.attributes && d.attributes.name })),
    new_pools: newPools,
    top_pools: topPools,
  };
} else {
  console.log("no PRO key — skipping onchain endpoints (they need a PRO key).");
}

snapshot.meta.endpoints = [...new Set(endpointsUsed)];
writeFileSync(OUT + "snapshot.json", JSON.stringify(snapshot, null, 2));
console.log("\nwrote data/snapshot.json");
console.log("endpoints used:", snapshot.meta.endpoints.join(" | "));
console.log("fetched_at:", fetchedAt);

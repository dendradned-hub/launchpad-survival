// Rebuild data/snapshot.json from data/raw/*.json with the improved stablecoin filter.
// No re-fetch of markets/categories/trending (cached raw files are reused).
// Only fetches market_chart files that are missing for the NEW top-5 per launchpad.
// Run: node scripts/rebuild-snapshot.mjs

import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";

const KEY_FILE = new URL("../.coingecko-key", import.meta.url).pathname;
let API_KEY = "";
try { const raw = readFileSync(KEY_FILE, "utf8").trim(); if (raw) API_KEY = raw; } catch { /* demo mode */ }
const BASE = API_KEY ? "https://pro-api.coingecko.com/api/v3" : "https://api.coingecko.com/api/v3";
const HEADERS = API_KEY
  ? { accept: "application/json", "x-cg-pro-api-key": API_KEY }
  : { accept: "application/json" };
const PACE_MS = API_KEY ? 1000 : 4000;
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

// v3 stablecoin filter: explicit ids + any token priced $0.90-$1.15 whose
// id/name/symbol mentions usd/dollar/stable/treasury/cash/yield/fund/wrapped/vault/eur,
// plus symbols usx/auto/usyc; tokenized RWA stocks/ETFs excluded at any price.
// Stablecoins and tokenized funds are not launched tokens and are excluded from all survival stats.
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
  if (/tokenized/i.test(hay)) return true; // RWA stocks/ETFs, any price
  const p = t.current_price;
  if (p != null && p >= 0.90 && p <= 1.15) {
    if (PEG_WORDS.test(hay)) return true;
  }
  return false;
};

const bucket = (v) => (v >= 100000 ? "thriving" : v >= 10000 ? "surviving" : v >= 100 ? "fading" : "dead");

async function getChart(id) {
  const file = RAW + `chart-${id}.json`;
  if (existsSync(file)) {
    try { return JSON.parse(readFileSync(file, "utf8")); } catch { /* refetch */ }
  }
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(`${BASE}/coins/${id}/market_chart?vs_currency=usd&days=30&interval=daily`, { headers: HEADERS });
    if (res.ok) {
      const data = await res.json();
      writeFileSync(file, JSON.stringify(data, null, 2));
      await sleep(PACE_MS);
      return data;
    }
    if (res.status === 429 && attempt < 3) { console.log(`  429 chart ${id} — waiting 65s`); await sleep(65000); continue; }
    throw new Error(`${res.status} on chart ${id}`);
  }
}

const prev = JSON.parse(readFileSync(OUT + "snapshot.json", "utf8"));
const snapshot = {
  meta: {
    ...prev.meta,
    processed_at_utc: new Date().toISOString(),
    stablecoin_filter:
      "v3: explicit stablecoin ids + any token priced $0.90-$1.15 whose id/name/symbol mentions usd/dollar/stable/treasury/cash/yield/fund/wrapped/vault/eur, plus symbols usx/auto/usyc; tokenized RWA stocks/ETFs excluded at any price. " +
      "Stablecoins and tokenized funds are not launched tokens and are excluded from all survival stats.",
  },
  launchpads: [],
  trending: prev.trending,
  categories: prev.categories,
  onchain: prev.onchain || null,
};

for (const lp of LAUNCHPADS) {
  const markets = JSON.parse(readFileSync(RAW + `markets-${lp.id}.json`, "utf8"));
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
  const rets = [];
  for (const t of entry.tokens.slice(0, 5)) {
    try {
      const chart = await getChart(t.id);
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
  console.log(`${lp.label}: n=${tokens.length} (excluded ${entry.excluded_stablecoins} stables) alive=${alive} (${(entry.survival_rate * 100).toFixed(1)}%) retention n=${rets.length}`);
  snapshot.launchpads.push(entry);
}

writeFileSync(OUT + "snapshot.json", JSON.stringify(snapshot, null, 2));
console.log("\nwrote data/snapshot.json (v3 filter)");

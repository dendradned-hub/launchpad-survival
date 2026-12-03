// Launchpad Survival — dashboard app.
// Data: CoinGecko public demo API (api.coingecko.com/api/v3, no key) for
// live markets + trending; the bundled snapshot also carries PRO onchain
// data (/onchain/networks/solana/new_pools + /onchain/.../pools + dexes),
// fetched at build time with a key that is NEVER shipped client-side —
// the onchain sections always render from the snapshot, clearly labelled.
// Strategy: render the bundled real snapshot immediately, then try the live
// API (markets per launchpad + trending). Live wins when it works; on any
// failure the snapshot stays, with a clear LIVE / SNAPSHOT badge.
// 30-day retention comes from the snapshot only (it needs 35 market_chart
// calls — too many for a page load).

const API = "https://api.coingecko.com/api/v3";
const LAUNCHPADS = [
  { id: "pump-fun", label: "Pump.fun" },
  { id: "letsbonk-fun-ecosystem", label: "BONK.fun" },
  { id: "believe-app-ecosystem", label: "Believe.app" },
  { id: "launchpad", label: "Launchpad platforms" },
  { id: "solana-meme-coins", label: "Solana Meme" },
  { id: "ai-agent-launchpad", label: "AI Agent Launchpad" },
  { id: "solana-ecosystem", label: "Solana Ecosystem (all)" },
];

// --- stablecoin filter v3 (mirrors scripts/rebuild-snapshot.mjs) ---
const STABLE_IDS = new Set(["tether","usd-coin","dai","ethena-usde","first-digital-usd","paypal-usd","true-usd","usdd","frax","susd","liquity-usd","gemini-dollar","paxos-standard","binance-usd","terrausd","usd-coin-wormhole","tether-wormhole","dai-wormhole"]);
const STABLE_SYMBOLS = new Set(["usdt","usdc","dai","usde","fdusd","pyusd","tusd","usdd","frax","susd","lusd","gusd","usdp","busd","ustc","usx","auto","usyc"]);
const PEG_WORDS = /usd|dollar|stable|treasury|cash|yield|fund|wrapped|vault|eur/i;
function isStable(t) {
  if (STABLE_IDS.has(t.id)) return true;
  if (STABLE_SYMBOLS.has((t.symbol || "").toLowerCase())) return true;
  const hay = `${t.id} ${t.name} ${t.symbol}`;
  if (/tokenized/i.test(hay)) return true;
  const p = t.current_price;
  if (p != null && p >= 0.9 && p <= 1.15 && PEG_WORDS.test(hay)) return true;
  return false;
}
const bucket = (v) => (v >= 100000 ? "thriving" : v >= 10000 ? "surviving" : v >= 100 ? "fading" : "dead");

// --- formatting ---
const fmtUSD = (n) => {
  if (n == null || isNaN(n)) return "—";
  if (n >= 1e9) return "$" + (n / 1e9).toFixed(2) + "B";
  if (n >= 1e6) return "$" + (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return "$" + (n / 1e3).toFixed(1) + "K";
  return "$" + n.toFixed(0);
};
const fmtPrice = (n) => {
  if (n == null || isNaN(n)) return "—";
  if (n >= 1) return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n >= 0.01) return "$" + n.toFixed(4);
  return "$" + n.toPrecision(2);
};
const fmtPct = (n, digits = 1) => (n == null || isNaN(n) ? "—" : (n * 100).toFixed(digits) + "%");
const fmtChange = (n) => {
  if (n == null || isNaN(n)) return "—";
  const s = n.toFixed(2) + "%";
  return (n >= 0 ? "+" : "") + s;
};
const fmtDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });
};
const fmtTimeUTC = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" }) + " UTC";
};
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// --- state ---
let snapshot = null;      // bundled real data (fetched 3 Dec 2026)
let liveMode = false;     // true when live markets+trending loaded
let dataDate = null;      // Date object of the data shown
let currentLps = [];      // launchpad entries currently displayed
let selectedLp = "pump-fun";

// --- processing (same shape as snapshot.launchpads entries) ---
function processMarkets(lp, markets) {
  const tokens = markets.filter((t) => !isStable(t));
  const counts = { thriving: 0, surviving: 0, fading: 0, dead: 0 };
  let volSum = 0, mcapSum = 0;
  for (const t of tokens) {
    counts[bucket(t.total_volume || 0)]++;
    volSum += t.total_volume || 0;
    mcapSum += t.market_cap || 0;
  }
  const alive = counts.thriving + counts.surviving;
  return {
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
    retention: null, // filled from snapshot (market_chart sample)
  };
}

// --- renderers ---
function renderBadge() {
  const badge = document.getElementById("data-badge");
  const upd = document.getElementById("data-updated");
  if (liveMode) {
    badge.textContent = "● LIVE — CoinGecko API";
    badge.className = "badge badge-live";
    upd.textContent = "Live data, just fetched. Retention sample from snapshot.";
  } else {
    badge.textContent = "● SNAPSHOT — live API unavailable";
    badge.className = "badge badge-snapshot";
    upd.textContent = "Showing real data pulled " + fmtDate(snapshot.meta.fetched_at_utc) + ".";
  }
}

function renderFindings() {
  const lps = currentLps.filter((l) => l.id !== "solana-ecosystem");
  const best = [...lps].sort((a, b) => b.survival_rate - a.survival_rate)[0];
  const worst = [...lps].sort((a, b) => a.survival_rate - b.survival_rate)[0];
  const totalTokens = lps.reduce((s, l) => s + l.total_tokens, 0);
  const totalAlive = lps.reduce((s, l) => s + l.alive, 0);
  const med30 = currentLps
    .map((l) => l.retention && l.retention.median_retention_30d)
    .filter((x) => x != null)
    .sort((a, b) => a - b);
  const med30mid = med30.length ? med30[Math.floor(med30.length / 2)] : null;
  const cards = [
    { big: fmtPct(best.survival_rate), cls: "good", label: `${best.label} leads survival — ${best.alive} of ${best.total_tokens} tokens still trade` },
    { big: fmtPct(worst.survival_rate), cls: "bad", label: `${worst.label} is the graveyard — only ${worst.alive} of ${worst.total_tokens} tokens still trade` },
    { big: fmtPct(totalTokens ? totalAlive / totalTokens : 0), cls: "", label: `Overall: ${totalAlive.toLocaleString()} of ${totalTokens.toLocaleString()} launchpad tokens alive` },
    { big: med30mid != null ? med30mid.toFixed(2) + "×" : "—", cls: "", label: "Median 30-day price retention of the top 5 tokens per launchpad" },
  ];
  document.getElementById("finding-cards").innerHTML = cards
    .map((c) => `<div class="card"><div class="big ${c.cls}">${c.big}</div><div class="label">${esc(c.label)}</div></div>`)
    .join("");
  document.getElementById("finding-note").textContent =
    "Takeaway: launching is easy, surviving is not. The big names hold their price; the long tail mostly goes quiet within weeks.";
}

function renderSurvivalTable() {
  const tbody = document.querySelector("#survival-table tbody");
  const sorted = [...currentLps].sort((a, b) => b.survival_rate - a.survival_rate);
  tbody.innerHTML = sorted.map((lp) => {
    const n = lp.total_tokens || 1;
    const pct = (c) => ((lp.counts[c] / n) * 100).toFixed(1) + "%";
    const r = lp.retention;
    return `<tr data-lp="${lp.id}" class="${lp.id === selectedLp ? "selected" : ""}">
      <td><strong>${esc(lp.label)}</strong>${lp.id === "solana-ecosystem" ? ' <span class="muted small">(benchmark)</span>' : ""}</td>
      <td class="num">${lp.total_tokens}</td>
      <td class="num">${lp.alive}</td>
      <td class="num"><strong>${fmtPct(lp.survival_rate)}</strong></td>
      <td class="bar-col"><div class="stack-bar" title="Thriving ${pct("thriving")} · Surviving ${pct("surviving")} · Fading ${pct("fading")} · Dead ${pct("dead")}">
        <span class="seg-thriving" style="width:${pct("thriving")}"></span><span class="seg-surviving" style="width:${pct("surviving")}"></span><span class="seg-fading" style="width:${pct("fading")}"></span><span class="seg-dead" style="width:${pct("dead")}"></span>
      </div></td>
      <td class="num">${fmtUSD(lp.total_volume_24h)}</td>
      <td class="num">${r ? `${r.held_7d}/${r.sample_size}` : "—"}</td>
      <td class="num">${r ? `${r.held_30d}/${r.sample_size}` : "—"}</td>
    </tr>`;
  }).join("");
  tbody.querySelectorAll("tr").forEach((tr) => {
    tr.addEventListener("click", () => { selectedLp = tr.dataset.lp; renderSurvivalTable(); renderExplorer(); });
  });
}

function renderRetention() {
  const el = document.getElementById("retention-bars");
  el.innerHTML = currentLps.map((lp) => {
    const r = lp.retention;
    if (!r) return "";
    const bar = (val, label) => {
      const w = Math.max(2, Math.min(100, (val || 0) * 100));
      return `<div class="ret-item"><div class="ret-label">${label}</div><div class="ret-bar"><span style="width:${w}%"></span></div><div class="ret-val">${val != null ? val.toFixed(2) + "×" : "—"}</div></div>`;
    };
    return `<div class="ret-row">
      <div class="ret-head"><span>${esc(lp.label)}</span><span>top 5 by market cap · ${r.sample_size} tokens</span></div>
      <div class="ret-track">${bar(r.median_retention_7d, "7-day median retention")}${bar(r.median_retention_30d, "30-day median retention")}</div>
    </div>`;
  }).join("");
}

function renderExplorer() {
  const sel = document.getElementById("lp-select");
  if (!sel.options.length) {
    sel.innerHTML = currentLps.map((lp) => `<option value="${lp.id}">${esc(lp.label)}</option>`).join("");
    sel.value = selectedLp;
    sel.addEventListener("change", () => { selectedLp = sel.value; renderSurvivalTable(); renderExplorer(); });
    document.getElementById("token-search").addEventListener("input", renderExplorer);
    document.getElementById("bucket-filter").addEventListener("change", renderExplorer);
  } else {
    sel.value = selectedLp;
  }
  const lp = currentLps.find((l) => l.id === selectedLp) || currentLps[0];
  const q = (document.getElementById("token-search").value || "").toLowerCase();
  const bf = document.getElementById("bucket-filter").value;
  const rows = lp.tokens.filter((t) =>
    (!q || t.name.toLowerCase().includes(q) || t.symbol.toLowerCase().includes(q)) &&
    (bf === "all" || t.bucket === bf)
  ).slice(0, 25);
  document.querySelector("#token-table tbody").innerHTML = rows.map((t, i) => `<tr>
    <td class="num">${t.market_cap_rank || i + 1}</td>
    <td><span class="token-cell">${t.image ? `<img src="${esc(t.image)}" alt="" loading="lazy">` : ""}<span><strong>${esc(t.name)}</strong> <span class="sym">${esc(t.symbol)}</span></span></span></td>
    <td class="num">${fmtPrice(t.price)}</td>
    <td class="num">${fmtUSD(t.market_cap)}</td>
    <td class="num">${fmtUSD(t.volume_24h)}</td>
    <td class="num ${t.change_24h >= 0 ? "pos" : "neg"}">${fmtChange(t.change_24h)}</td>
    <td><span class="pill pill-${t.bucket}">${t.bucket}</span></td>
  </tr>`).join("");
  document.getElementById("token-count").textContent =
    `Showing ${rows.length} of ${lp.tokens.length} tokens in ${lp.label} (top 25 max — use search or the status filter to narrow down). Statuses: thriving ≥ $100k vol · surviving ≥ $10k · fading ≥ $100 · dead < $100.`;
}

function renderTrending(trending) {
  const coins = (trending && trending.coins ? trending.coins : []).slice(0, 10);
  document.getElementById("trending-list").innerHTML = coins.map((c, i) => {
    const it = c.item || {};
    const chg = it.data && it.data.price_change_percentage_24h ? it.data.price_change_percentage_24h.usd : null;
    return `<li><span class="rank">${i + 1}</span><span><span class="tname">${esc(it.name)}</span> <span class="tsym">${esc(it.symbol)}</span></span><span class="tmeta">${chg != null ? `<span class="${chg >= 0 ? "pos" : "neg"}">${fmtChange(chg)}</span>` : ""} ${it.market_cap_rank ? "· #" + it.market_cap_rank : ""}</span></li>`;
  }).join("") || "<li>No trending data available.</li>";
}

function renderNewLaunches() {
  const eco = currentLps.find((l) => l.id === "solana-ecosystem");
  const list = document.getElementById("new-list");
  if (!eco) { list.innerHTML = "<li>No data.</li>"; return; }
  const cutoff = (dataDate || new Date()).getTime() - 30 * 24 * 3600 * 1000;
  const fresh = eco.tokens
    .filter((t) => t.ath_date && new Date(t.ath_date).getTime() >= cutoff)
    .sort((a, b) => (b.volume_24h || 0) - (a.volume_24h || 0))
    .slice(0, 10);
  list.innerHTML = fresh.map((t, i) => `<li><span class="rank">${i + 1}</span><span><span class="tname">${esc(t.name)}</span> <span class="tsym">${esc(t.symbol)}</span></span><span class="tmeta">ATH ${fmtDate(t.ath_date)} · ${fmtUSD(t.volume_24h)} vol</span></li>`).join("")
    || "<li>No Solana Ecosystem token hit its all-time high in the last 30 days.</li>";
}

function renderNewPools() {
  const note = document.getElementById("new-pools-note");
  const tbody = document.querySelector("#new-pools-table tbody");
  const oc = snapshot && snapshot.onchain;
  if (!oc || !oc.new_pools || !oc.new_pools.length) {
    note.textContent = "Onchain pool data is not in this snapshot (it needs the PRO API at build time).";
    tbody.innerHTML = "";
    return;
  }
  const pools = oc.new_pools;
  const times = pools.map((p) => new Date(p.pool_created_at).getTime()).filter((t) => !isNaN(t));
  const spanMin = times.length ? Math.max(1, Math.round((Math.max(...times) - Math.min(...times)) / 60000)) : 0;
  const dexCounts = {};
  for (const p of pools) dexCounts[p.dex_name || "unknown"] = (dexCounts[p.dex_name || "unknown"] || 0) + 1;
  const dexStr = Object.entries(dexCounts).sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} ${c}`).join(" · ");
  const snapDate = snapshot.meta.fetched_at_utc ? fmtDate(snapshot.meta.fetched_at_utc) : "";
  note.textContent = `${pools.length} new pools created within ~${spanMin} minutes of the snapshot (${snapDate}) — about ${Math.round(pools.length / Math.max(1, spanMin))} launches per minute. By launchpad: ${dexStr}.`;
  tbody.innerHTML = pools.slice(0, 30).map((p) => {
    const tx = p.tx_h24 ? (p.tx_h24.buys || 0) + (p.tx_h24.sells || 0) : null;
    const txTitle = p.tx_h24 ? `${p.tx_h24.buys || 0} buys · ${p.tx_h24.sells || 0} sells · ${p.tx_h24.buyers || 0} buyers` : "";
    return `<tr>
      <td><a href="https://www.geckoterminal.com/solana/pools/${esc(p.address)}" target="_blank" rel="noopener"><strong>${esc(p.name)}</strong></a></td>
      <td>${esc(p.dex_name || "—")}</td>
      <td class="num" title="${esc(p.pool_created_at)}">${fmtTimeUTC(p.pool_created_at)}</td>
      <td class="num">${fmtUSD(p.fdv_usd)}</td>
      <td class="num">${fmtUSD(p.reserve_usd)}</td>
      <td class="num">${fmtUSD(p.volume_usd_h24)}</td>
      <td class="num" title="${esc(txTitle)}">${tx != null ? tx.toLocaleString() : "—"}</td>
    </tr>`;
  }).join("");
}

function renderTopPools() {
  const tbody = document.querySelector("#top-pools-table tbody");
  const oc = snapshot && snapshot.onchain;
  if (!oc || !oc.top_pools || !oc.top_pools.length) { tbody.innerHTML = ""; return; }
  tbody.innerHTML = oc.top_pools.map((p) => `<tr>
    <td><a href="https://www.geckoterminal.com/solana/pools/${esc(p.address)}" target="_blank" rel="noopener"><strong>${esc(p.name)}</strong></a></td>
    <td>${esc(p.dex_name || "—")}</td>
    <td class="num"><strong>${fmtUSD(p.volume_usd_h24)}</strong></td>
    <td class="num">${fmtUSD(p.reserve_usd)}</td>
    <td class="num">${fmtUSD(p.fdv_usd)}</td>
    <td class="num ${p.price_change_h24 >= 0 ? "pos" : "neg"}">${fmtChange(p.price_change_h24)}</td>
  </tr>`).join("");
}

function renderAll(trending) {
  renderBadge();
  renderFindings();
  renderSurvivalTable();
  renderRetention();
  renderExplorer();
  renderTrending(trending);
  renderNewLaunches();
  renderNewPools();
  renderTopPools();
}

// --- data loading ---
async function loadSnapshot() {
  const res = await fetch("data/snapshot.json");
  if (!res.ok) throw new Error("snapshot fetch failed: " + res.status);
  snapshot = await res.json();
  dataDate = new Date(snapshot.meta.fetched_at_utc);
  currentLps = snapshot.launchpads;
  liveMode = false;
  renderAll(snapshot.trending);
}

async function loadLive() {
  const badge = document.getElementById("data-badge");
  badge.textContent = "● Fetching live data…";
  badge.className = "badge badge-loading";
  // Hard timeout so a stalled live fetch can never leave the badge hanging:
  // after 15s we give up and stay on the snapshot.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  const jobs = LAUNCHPADS.map((lp) =>
    fetch(`${API}/coins/markets?vs_currency=usd&category=${lp.id}&order=market_cap_desc&per_page=250&page=1&sparkline=false&price_change_percentage=24h`, { signal: ctrl.signal })
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then((markets) => ({ lp, markets }))
      .catch(() => null)
  );
  jobs.push(
    fetch(`${API}/search/trending`, { signal: ctrl.signal })
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .catch(() => null)
  );
  const results = await Promise.all(jobs).catch(() => null);
  clearTimeout(timer);
  if (!results) return false;
  const trendingLive = results[results.length - 1];
  const ok = results.slice(0, -1).filter(Boolean);
  if (ok.length < 5) return false; // not enough live data — keep snapshot
  const byId = Object.fromEntries(currentLps.map((l) => [l.id, l]));
  currentLps = ok.map(({ lp, markets }) => {
    const entry = processMarkets(lp, markets);
    entry.retention = byId[lp.id] ? byId[lp.id].retention : null; // retention sample stays from snapshot
    return entry;
  });
  // keep snapshot entries for any failed category
  for (const lp of LAUNCHPADS) {
    if (!currentLps.find((l) => l.id === lp.id)) currentLps.push(byId[lp.id]);
  }
  currentLps.sort((a, b) => LAUNCHPADS.findIndex((l) => l.id === a.id) - LAUNCHPADS.findIndex((l) => l.id === b.id));
  dataDate = new Date();
  liveMode = true;
  renderAll(trendingLive || snapshot.trending);
  return true;
}

document.getElementById("refresh-btn").addEventListener("click", async () => {
  const ok = await loadLive().catch(() => false);
  if (!ok) renderBadge(); // stays on snapshot, badge explains why
});

(async () => {
  try {
    await loadSnapshot();
  } catch (e) {
    document.getElementById("data-badge").textContent = "● Could not load data";
    document.getElementById("data-updated").textContent = "Snapshot failed to load: " + e.message;
    return;
  }
  // Try live in the background; snapshot is already on screen.
  // If live fails or times out, fall back to the snapshot badge.
  loadLive().then((ok) => { if (!ok) renderBadge(); }).catch(() => renderBadge());
})();

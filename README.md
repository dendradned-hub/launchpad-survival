# Launchpad Survival — a Solana long-tail study

**Most Solana tokens die quiet deaths. We tracked the top tokens from every major Solana launchpad and asked one question: who is still trading?**

Launchpad Survival is a static web dashboard built for the **Superteam Earn × CoinGecko "Long Tail: Analytics, Data & Media"** track. It is original work, built from scratch in December 2026 (no template, no kit) — plain HTML/CSS/JS, no build step, no framework. All numbers come from the real CoinGecko API; nothing is invented or hard-coded.

- **Live demo:** _(deploy this folder to any static host — see [Demo link](#demo-link))_
- **Hackathon track:** [Long Tail: Analytics, Data & Media](https://superteam.fun/earn/listing/long-tail-analytics-data-and-media-with-coingecko-data/) — 1st $3,000 USDC · 2nd $2,000 · 3rd $1,250
- **Submissions close:** 15 Dec 2026, 23:59 UTC · **Results:** 22 Dec 2026
- **Author:** Dendra Anugrah ([@Dendra79](https://superteam.fun/earn/t/Dendra79) on Superteam Earn)

## Screenshots

Desktop — headline findings and the survival table:

![Launchpad Survival — desktop, headline findings and survival by launchpad](screenshots/desktop-top.png)

Desktop — the full page, including the onchain "Just launched" feed and top pools:

![Launchpad Survival — desktop, full page](screenshots/desktop-full.png)

Mobile — the same dashboard on a phone (cards stack, tables scroll horizontally):

![Launchpad Survival — mobile](screenshots/mobile.png)

## The headline numbers

Snapshot pulled **3 Dec 2026** (markets/trending ~09:03 UTC, onchain pools ~09:19 UTC). A token counts as **alive** when its 24h trading volume is ≥ $10,000 — someone is actually trading it. Universe: top 250 tokens by market cap per CoinGecko category. Stablecoins and tokenized funds excluded (see [Methodology](#methodology)).

| Launchpad | Tokens | Alive | Survival | 24h volume | 7d median retention* | 30d median retention* |
|---|---|---|---|---|---|---|
| Pump.fun | 250 | 139 | **55.6%** | $125.3M | 1.01× | 0.82× |
| Solana Meme | 250 | 132 | 52.8% | $398.8M | 0.96× | 0.72× |
| Launchpad platforms | 250 | 84 | 33.6% | $371.3M | 0.95× | 0.77× |
| AI Agent Launchpad | 112 | 27 | 24.1% | $89.8M | 0.96× | 0.71× |
| BONK.fun | 116 | 8 | 6.9% | $17.8M | 1.00× | 0.77× |
| Believe.app | 33 | 2 | 6.1% | $2.4M | 0.90× | 0.85× |
| **All launchpads** | **1,011** | **392** | **38.8%** | — | — | — |
| Solana Ecosystem (benchmark) | 187 | 166 | 88.8% | $7.30B | 0.92× | 0.72× |

\* Median price retention of each launchpad's top 5 tokens by market cap (price now / price 7 or 30 days ago). "Held" means still above half that price — 5/5 held at 7 days on every launchpad, and 5/5 at 30 days except Solana Meme (4/5).

**Three things the data says:**

1. **Launching is easy, surviving is not.** Only 38.8% of launchpad tokens still trade. The big names hold their price (median 30-day retention 0.71–0.85×); the long tail mostly goes quiet within weeks.
2. **Pump.fun is the only launchpad where a coin flip favours survival** (55.6%). BONK.fun (6.9%) and Believe.app (6.1%) are graveyards by comparison — 80 and 25 dead tokens respectively.
3. **The launch flow never stops.** In the ~2 minutes covered by the onchain snapshot, **60 new Solana pools were created — about 30 launches per minute** — 44 of them on Pump.fun (73%), the rest on PumpSwap, Raydium Launchlab, StonkFun and Meteora. Meanwhile the top pool by 24h volume, SOL/USDC, did $89.6M — volume concentrates in a handful of pools while most new tokens sit near zero.

## Setup

No build step, no dependencies. Any static file server works.

```bash
# 1. Clone the repo
git clone https://github.com/dendradned-hub/launchpad-survival.git
cd launchpad-survival

# 2. Serve it locally (any of these)
python3 -m http.server 8000
# or: npx serve .
# or: open index.html directly (the bundled snapshot still renders;
#      live API calls need http(s) because of CORS in some browsers)

# 3. Open http://localhost:8000
```

To refresh the data snapshot with fresh API data:

```bash
node scripts/fetch-data.mjs        # re-fetches everything it can (resumes from data/raw/)
node scripts/rebuild-snapshot.mjs  # re-processes data/raw/ with the current filter, no market re-fetch
```

Both scripts are plain Node.js (v18+) with no dependencies — they use the built-in `fetch`.

### Demo link

The app is a static site: deploy this folder to any static host and the URL is the demo link.

- **GitHub Pages:** Settings → Pages → Deploy from branch → pick the branch and `/` (root). Demo URL becomes `https://<user>.github.io/launchpad-survival/`.
- **Netlify / Vercel / Cloudflare Pages:** drag-and-drop this folder, or connect the repo — no build command needed, publish directory is the repo root.

The public demo needs **no API key**: it tries the keyless CoinGecko demo API from the browser and falls back to the bundled real snapshot (`data/snapshot.json`) when the API is unreachable, so the page never shows an empty state. The badge in the header always says which one you are looking at — `● LIVE — CoinGecko API` or `● SNAPSHOT — live API unavailable`.

## .env.example

There is no runtime configuration to fill in — the app works with no key. `.env.example` documents the **optional** keys:

- **Build-time PRO key (recommended):** save a CoinGecko Analyst/PRO key into `.coingecko-key` (mode 600, gitignored, never committed) and `scripts/fetch-data.mjs` will use it to fetch the Onchain endpoints at build time. See [API-key upgrade path](#api-key-upgrade-path).
- **Demo API key (optional):** a free demo key raises the demo-tier limit from 30 to 10,000 calls/month. The app does not use it by default.
- **Proxy URL (optional):** if you deploy behind a server-side proxy.

See the comments inside [.env.example](.env.example) — it contains no real values.

## How CoinGecko API is used

CoinGecko is the core data source — every number on the page comes from it, through two tiers:

**Live from the browser (keyless demo API, `api.coingecko.com/api/v3`)**

The app first renders the bundled snapshot, then tries the live API in the background and swaps in fresh data when it works:

| Endpoint | Used for |
|---|---|
| `GET /coins/markets?category=<launchpad>&order=market_cap_desc&per_page=250` (×7 categories) | Survival stats, token explorer, volumes, market caps |
| `GET /search/trending` | "Trending now" list |
| `GET /coins/categories` | Category discovery (fetch script) |

If fewer than 5 of the 7 market calls succeed, the page keeps the snapshot and says so in the badge. A "Refresh live data" button retries on demand. Live calls time out after 15s so the badge can never hang.

**At build time (PRO API, `pro-api.coingecko.com/api/v3`, key never shipped)**

The Onchain endpoints need a PRO key, so they are fetched by `scripts/fetch-data.mjs` and baked into the snapshot — the browser never sees the key:

| Endpoint | Used for |
|---|---|
| `GET /onchain/networks/solana/new_pools?include=dex,base_token,quote_token&page=1..3` | "Just launched" — 60 newest Solana pools, with launchpad (DEX), creation time, FDV, reserve, 24h volume and transactions |
| `GET /onchain/networks/solana/pools?sort=h24_volume_usd_desc&include=dex,base_token,quote_token` | "Where Solana's volume actually goes" — top 20 pools by 24h volume |
| `GET /onchain/networks/solana/dexes` | The 40-DEX registry (Pump.fun, letsbonk.fun, Raydium Launchlab, Meteora DBC, Moonshot, …) that maps pools to launchpads |

The demo tier cannot call these endpoints keyless — the app labels the onchain sections as snapshot data and refreshes them whenever the snapshot is rebuilt.

**Endpoints that were key-gated (and how the design adapted):** the Onchain endpoints above are PRO-only, so they are build-time only (see above) instead of live. The 7/30-day retention view is a price-retention proxy from `/coins/{id}/market_chart` (top 5 tokens per launchpad) because the demo API has no per-token launch date or historical liquidity — that limitation is stated on the page and in [Methodology](#methodology), not hidden.

## How Solana is used

Solana is the entire subject of the study, not a garnish:

- **Every token studied lives on Solana.** The categories are Solana launchpad ecosystems — Pump.fun, BONK.fun (letsbonk.fun), Believe.app, Solana Meme, AI Agent Launchpad — plus the Solana Ecosystem benchmark. Prices, volumes and market caps are Solana onchain market data as indexed by CoinGecko.
- **Launchpads are Solana's token factories.** The survival question only makes sense on Solana, where anyone can launch a token in minutes — hence the ~30 new pools per minute in the onchain feed.
- **The onchain sections are raw Solana DEX data:** new pools and top pools across Solana DEXes (Pump.fun, PumpSwap, Raydium Launchlab, Meteora DBC/DAMM V2, StonkFun, …), with pool addresses linking out to GeckoTerminal's Solana pool pages.
- **The Solana Ecosystem benchmark** (187 tokens, 88.8% alive, $7.30B daily volume) is the control group: it shows what "established Solana" looks like next to the launchpad long tail.

## Methodology

- **Universe:** top 250 tokens by market cap per CoinGecko category (`/coins/markets`, `vs_currency=usd`), fetched 3 Dec 2026. The demo tier returns at most 250 per category and is rate-limited (30 calls/min), so the universe is the top 250, not every token ever launched.
- **Stablecoin filter (v3):** stablecoins and tokenized funds are not launched tokens and are excluded from all survival stats. Excluded: explicit stablecoin ids (USDT, USDC, DAI, USDe, FDUSD, PYUSD, …), symbols `usdt/usdc/dai/usde/fdusd/pyusd/tusd/usdd/frax/susd/lusd/gusd/usdp/busd/ustc/usx/auto/usyc`, any token priced $0.90–$1.15 whose id/name/symbol mentions usd/dollar/stable/treasury/cash/yield/fund/wrapped/vault/eur, and anything mentioning "tokenized" (RWA stocks/ETFs) at any price. 63 such tokens were excluded from the Solana Ecosystem benchmark alone.
- **Alive:** 24h trading volume ≥ $10,000. Buckets: **thriving** ≥ $100k · **surviving** ≥ $10k · **fading** ≥ $100 · **dead** < $100.
- **7/30-day retention (proxy, labelled as such):** from `GET /coins/{id}/market_chart?days=30` for the top 5 tokens per launchpad by market cap. Retention = current price / price 7 (or 30) days ago; "held" = retention ≥ 0.5. This measures whether the biggest tokens held their price — it is **not** a launch-date cohort, because the demo API exposes no per-token launch date or historical liquidity.
- **New launches (ATH proxy):** the "New launches" list shows Solana Ecosystem tokens whose all-time-high date is within the last 30 days — the freshest launches still making noise. The "Just launched" table is the stronger signal: real new pools from the Onchain API.
- **Onchain pools:** `new_pools` returns the newest pools first (20 per page; pages 1–3 = 60 pools, covering ~2 minutes of launches). Pool fields shown: name, DEX (launchpad), creation time, FDV, reserve, 24h volume, 24h transactions (buys/sells/buyers).
- **Snapshot:** `data/snapshot.json` (1.3 MB) holds the processed data; `data/raw/` (2.1 MB) holds the verbatim API responses, so any number can be traced back to the exact response it came from. `snapshot.meta` records the fetch time, the source (PRO vs demo), the full endpoint list, and this methodology.

## Project structure

```
launchpad-survival/
├── index.html            # dashboard markup (sections: findings, survival table,
│                         #   retention, token explorer, trending, new launches,
│                         #   just-launched pools, top pools, methodology)
├── styles.css            # dark theme, responsive (mobile-first tables, stacked cards)
├── app.js                # renders snapshot instantly, then tries the live demo API;
│                         #   onchain sections render from the snapshot only
├── data/
│   ├── snapshot.json     # processed real data (markets + trending + onchain)
│   └── raw/              # verbatim CoinGecko responses (auditable)
├── scripts/
│   ├── fetch-data.mjs    # pulls all endpoints (PRO if .coingecko-key exists,
│                         #   else demo), resumes from data/raw/, writes snapshot
│   └── rebuild-snapshot.mjs  # re-processes data/raw/ with the current filter
├── screenshots/          # desktop-top.png, desktop-full.png, mobile.png
├── .env.example          # documents the optional keys (no real values)
├── .gitignore            # .coingecko-key, .env, node_modules — never committed
└── README.md             # this file
```

## API-key upgrade path

The app is fully functional keyless. The upgrade path is for **fresher onchain data**, and it never exposes a key in the browser:

1. Get a CoinGecko Analyst API key — free for this hackathon until 31 Dec 2026 at <https://www.coingecko.com/en/api/pricing> (claim via the track's API-access form).
2. Save the key — key only, no quotes — into `.coingecko-key` in the repo root (`chmod 600`). It is gitignored; never commit it, never paste it into any shipped file.
3. Run `node scripts/fetch-data.mjs`. The script detects the key, switches to the PRO root `https://pro-api.coingecko.com/api/v3` with header `x-cg-pro-api-key`, fetches the Onchain endpoints plus the standard ones (higher rate limits, no 429s), and writes the results into `data/snapshot.json`.
4. Redeploy the static folder. The onchain sections now show the fresh snapshot; the browser still calls only the keyless demo API for live markets.

Note: a PRO key does **not** work on the demo root — `api.coingecko.com` rejects it with error 10010 and tells you to use `pro-api.coingecko.com`. The fetch script handles this automatically.

## Attribution

Data provided by [CoinGecko](https://www.coingecko.com/). Launchpad Survival is an independent study built for the Superteam Earn × CoinGecko Long Tail track — not affiliated with CoinGecko or any launchpad. Pool links go to [GeckoTerminal](https://www.geckoterminal.com/) (CoinGecko's onchain explorer).

## Limitations (stated honestly)

- The universe is the **top 250 tokens by market cap per launchpad**, not every token ever launched — the true long tail is far bigger and almost certainly worse.
- The 7/30-day view is a **price-retention proxy** for the top 5 tokens, not a launch-date cohort — the demo API has no per-token launch date or historical liquidity.
- Survival is a **liquidity snapshot** (24h volume ≥ $10k), not a verdict on a token's quality — a token can be alive and still a terrible investment.
- The onchain pool feed covers **~2 minutes of launches** per snapshot (60 pools); re-run the fetch script to refresh it.
- This is not financial advice.

## License

MIT — free to reuse the code; please keep the CoinGecko attribution wherever the data is shown.

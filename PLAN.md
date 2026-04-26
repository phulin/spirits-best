# Spirits Best — Plan

## 1. Stack (pinned to current as of 2026-04-26)

**Frontend**
- SolidJS `1.9.x` (skip Solid 2.0 beta and SolidStart 2.0 alpha — not stable)
- `@solidjs/router`
- `@tanstack/solid-query` `5.96.x` for server state
- `vite-plugin-pwa` with `virtual:pwa-register/solid` for installable mobile feel
- Plain CSS or Tailwind — your call; swipe UI is small enough that either works

**Build / serve**
- Vite + **`@cloudflare/vite-plugin`** — runs the Worker natively in Vite dev (HMR for both frontend and Worker), and builds a single deploy artifact where the Worker serves static assets and `/api/*` from the same origin
- `wrangler` `4.84.x` for deploy/secrets/migrations
- `compatibility_date = "2026-04-24"`, `compatibility_flags = ["nodejs_compat"]`

**Backend (Workers)**
- Hono `4.12.x` for `/api` routing
- D1 (GA, 10 GB/db on paid) + **Drizzle ORM** for the relational store
- Vectorize (GA, 5M dim/index) for recommender similarity search
- Workers AI `@cf/google/embeddinggemma-300m` (768-dim) to embed spirit metadata
- Queues for async jobs (rating recompute, embedding backfill, UPC lookups)

**Auth**
- v1: anonymous device-bound session via signed cookie (no signup friction; swipes attached to a `device_id`). This is fine because the value of the app is in the swiping, and a sign-in wall kills cold-start.
- v2: **Better Auth** + `better-auth-cloudflare` adapter (D1 + KV) for users who want to merge devices / sync.

**Rating**
- Start with plain ELO (10 lines, K=24-ish, inline). Move to **Glicko-2** via `glicko2.ts` once we want rating uncertainty for smarter pair selection.

## 2. Data sources

**Seed**
- **Open Food Facts** (ODbL, free): ~3K spirits with EAN/UPC + ABV + brand + country + image. Noisy tagging — post-filter by `categories_tags` ∩ ABV>15%. Global baseline.
- **COLA Cloud** (commercial, free starter tier): ~575K UPCs OCR'd from US TTB label images, tied to brand/class/type. US backbone.

**Runtime UPC fallback**
- **UPCitemdb DEV** ($99/mo, 20K lookups/day) for unknown scans. Trigger only when a user scans a UPC we don't have, then enqueue an enrichment job.

**Enrichment**
- Wikidata (CC0, SPARQL) for distillery, region, age statements, parent company.
- WHISKY:EDITION free API for whisky tasting metadata.

**Crowdsource gaps**
- After every Nth swipe, surface "does this look right? [edit]" — collect ABV/age/region corrections. Bake user contributions in from day one; the ranking interaction is the funnel.

**Skip**: Distiller (partner-only API), Drizly (shut down 2024), retailer scraping (ToS), GS1 (paywalled).

## 3. Data model (D1 / Drizzle)

```
spirits        id, upc (unique), name, brand, distillery, category, subcategory,
               abv, country, region, age_years, image_url, source, source_id,
               created_at, updated_at, embedding_version
spirit_aliases id, spirit_id, alt_upc | alt_name        (merge duplicates over time)
ratings        spirit_id, elo, rd (Glicko), volatility, n_battles, last_battle_at
users          id, kind ('device'|'account'), created_at  (account fields later)
sessions       id, user_id, ua, ip_hash, created_at
battles        id, user_id, left_id, right_id, winner_id, shown_at, decided_at,
               left_elo_before, right_elo_before, k_factor
user_prefs     user_id, spirit_id, score    (derived: +1 win / -1 loss, decayed)
contributions  id, user_id, spirit_id, field, old_value, new_value, status
```

Vectorize index `spirits-v1`: 768-dim, metadata `{category, subcategory, abv_bucket, country}` for filtering.

## 4. Pair selection algorithm

Random pairs converge painfully slowly with thousands of items. Layered approach:

1. **Cold-start spirits** (n_battles < 10): inject ~30% of pairs from this pool so new items get seeded.
2. **Skill-matched**: pick a left spirit weighted by `1/(n_battles+1)` (favor under-rated items), then pick a right spirit with Glicko rating within ±RD via D1 index lookup.
3. **Personalized** (after user has ~20 swipes): with 50% probability, replace right with a Vectorize ANN neighbor of left filtered to spirits the user hasn't seen, so we get informative within-category matchups instead of "vodka vs cask-strength scotch".
4. **Anti-repeat**: store last 200 `(left,right)` per user in KV with TTL.

## 5. Recommender

Two layers, both cheap:

- **Item embeddings**: at ingest, embed `"{name} {brand} {category} {region} {age} {abv}"` with `embeddinggemma-300m` → Vectorize. Used for "more like this" and pair selection.
- **User vector**: maintain `user_pref_vector = decay·prev + α·(emb(winner) − emb(loser))` per battle (in-D1 blob, recomputed in Queue consumer). Top-K recommendations = Vectorize ANN(user_pref_vector, filter by category if user wants).

Enough for v1. Real CF / matrix-factorization is overkill until ≥50K active swipers.

## 6. UI sketch (mobile-first SolidJS)

- Single-screen swipe deck: two cards stacked or side-by-side (responsive — stacked on phones, side-by-side on tablet+).
- Touch handlers: `pointerdown/move/up`, translate + rotate the chosen card off-screen, optimistic POST to `/api/battles`. No swipe-lib dependency — ~80 LOC.
- Card front: image (lazy), name, brand, category chip, ABV, optional age. Tap → flip for tasting notes / "edit this entry".
- Bottom nav: Swipe / Leaderboard / Scan UPC / Profile.
- Scan: `BarcodeDetector` API where supported, fallback to ZXing-wasm. Result → `/api/spirits/by-upc/:upc`; if 404, kick a UPCitemdb lookup job and show a "we'll have it next time" toast.

## 7. Worker API (Hono)

```
GET  /api/pair                    → { left, right, battle_id }
POST /api/battles/:id             { winner: 'left'|'right' }      idempotent on battle_id
GET  /api/spirits/:id
GET  /api/spirits/by-upc/:upc
GET  /api/leaderboard?cat=...
GET  /api/me/recommendations
POST /api/contributions
POST /api/auth/...                (later, Better Auth)
```

ELO update happens synchronously in the battle POST (D1 transaction). Vectorize/embedding updates are queued.

## 8. Phased build

**Phase 0 — scaffold (½ day)**
- `npm create vite` → Solid TS template
- Add `@cloudflare/vite-plugin`, `wrangler.toml`, Hono Worker entry, `/api/health`
- D1 + Drizzle wired, first migration, deploy preview

**Phase 1 — data ingest (1–2 days)**
- One-shot Node script: pull Open Food Facts spirits dump, filter, write to D1
- Sign up for COLA Cloud free tier, ingest barcodes + label metadata
- Dedupe by UPC; conflict → keep highest-quality source
- Embed all + upsert Vectorize

**Phase 2 — swipe MVP (2–3 days)**
- Anonymous device session, pair endpoint (random + cold-start weighting), battle endpoint with ELO, basic swipe UI

**Phase 3 — leaderboard + scan (1–2 days)**
- Category-filtered leaderboards, UPC scan flow, UPCitemdb fallback queue

**Phase 4 — recommender (2 days)**
- User vector maintenance, Vectorize-driven pair selection, `/me/recommendations`

**Phase 5 — accounts + contributions (open-ended)**
- Better Auth for device-merge, contribution moderation queue, Glicko-2 swap

## 9. Risks / things to decide before coding

- **Image rights**: Open Food Facts images are user-submitted under CC-BY-SA — fine to display with attribution, not fine to claim ownership. COLA labels are US-government public-domain-ish. Decide attribution UX.
- **Legal**: alcohol app → age gate on first visit, geo-block where required.
- **Ranking gameability**: rate-limit per-device + Turnstile after suspicious patterns.
- **Cost ceiling**: Workers AI embeddings billed per neuron — embed at ingest only, not per request. Vectorize cost scales with stored dimensions; 100K spirits × 768 dims is well within free-ish range.

/**
 * Pulls spirits from Open Food Facts and writes a normalized JSONL file
 * to data/spirits-off.jsonl. ODbL — attribution required at display time.
 *
 *   npm run ingest:off
 *
 * The OFF public instance is flaky, so this script:
 *  - appends new records to the JSONL file after every successful page,
 *    so a crash mid-run doesn't lose work,
 *  - on startup, reads any existing JSONL to seed the dedupe set so
 *    re-running just fills in what's missing,
 *  - on terminal failure (retries exhausted), exits non-zero but leaves
 *    everything fetched so far on disk.
 */
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";

const OUT_DIR = join(process.cwd(), "data");
const OUT_FILE = join(OUT_DIR, "spirits-off.jsonl");

const FIELDS = [
  "code",
  "product_name",
  "brands",
  "categories_tags",
  "countries_tags",
  "origins_tags",
  "alcohol_by_volume_value",
  "alcohol_by_volume_100g",
  "alcohol_value",
  "image_front_url",
  "image_url",
].join(",");

const BASE = "https://world.openfoodfacts.org/api/v2/search";
const PAGE_SIZE = 100;
const PAGE_DELAY_MS = 750;
const MAX_RETRIES = 5;

type OffProduct = {
  code?: string;
  product_name?: string;
  brands?: string;
  categories_tags?: string[];
  countries_tags?: string[];
  origins_tags?: string[];
  alcohol_by_volume_value?: number | string;
  alcohol_by_volume_100g?: number | string;
  alcohol_value?: number | string;
  image_front_url?: string;
  image_url?: string;
};

type Normalized = {
  source: "off";
  source_id: string;
  upc: string;
  name: string;
  brand: string | null;
  category: string | null;
  subcategory: string | null;
  abv: number | null;
  country: string | null;
  region: string | null;
  age_years: null;
  image_url: string | null;
};

const CATEGORY_MAP: Array<[RegExp, string, string?]> = [
  [/\bwhisk(e)?ys?\b|\bwhisky\b|\bbourbons?\b|\bscotch\b|\brye\b/i, "whisky"],
  [/\bvodkas?\b/i, "vodka"],
  [/\bgins?\b/i, "gin"],
  [/\btequilas?\b/i, "tequila"],
  [/\bmezcals?\b/i, "mezcal"],
  [/\brums?\b/i, "rum"],
  [/\bbrand(y|ies)\b|\bcognac\b|\barmagnac\b/i, "brandy"],
  [/\bliqueurs?\b/i, "liqueur"],
  [/\bbitters?\b/i, "bitters"],
  [/\babsinthes?\b/i, "absinthe"],
  [/\bsoju\b/i, "soju"],
  [/\bsake\b/i, "sake"],
  [/\bschnapps\b/i, "schnapps"],
  [/\bvermouth\b/i, "vermouth"],
];

function pickCategory(tags: string[] | undefined): string | null {
  if (!tags) return null;
  const joined = tags.join(" ").toLowerCase();
  for (const [re, cat] of CATEGORY_MAP) {
    if (re.test(joined)) return cat;
  }
  return null;
}

function stripPrefix(tag: string | undefined): string | null {
  if (!tag) return null;
  // tags look like "en:france" or "fr:france"
  const idx = tag.indexOf(":");
  return (idx >= 0 ? tag.slice(idx + 1) : tag).replace(/-/g, " ");
}

function parseAbv(p: OffProduct): number | null {
  const candidates = [p.alcohol_by_volume_value, p.alcohol_by_volume_100g, p.alcohol_value];
  for (const v of candidates) {
    if (v == null) continue;
    const n = typeof v === "number" ? v : parseFloat(v);
    if (!Number.isNaN(n) && Number.isFinite(n)) return n;
  }
  return null;
}

function isSpiritsTagged(tags: string[] | undefined): boolean {
  if (!tags) return false;
  return tags.some((t) => /spirits?$|^en:spirits|^en:hard-liquors?$/.test(t));
}

function normalize(p: OffProduct): Normalized | null {
  const upc = (p.code ?? "").trim();
  if (!upc || !/^\d{8,14}$/.test(upc)) return null;
  const name = (p.product_name ?? "").trim();
  if (!name) return null;
  const abv = parseAbv(p);
  const category = pickCategory(p.categories_tags);
  // Keep the row if (a) we recognise a specific spirit category, or
  // (b) it's tagged as spirits and ABV looks like a spirit (>=15).
  if (!category) {
    if (!isSpiritsTagged(p.categories_tags)) return null;
    if (abv === null || abv < 15) return null;
  } else if (abv !== null && abv < 15) {
    // A "vodka" with 5% ABV is mistagged.
    return null;
  }
  return {
    source: "off",
    source_id: upc,
    upc,
    name,
    brand: (p.brands ?? "").split(",")[0]?.trim() || null,
    category: category ?? "other",
    subcategory: null,
    abv,
    country: stripPrefix(p.countries_tags?.[0]),
    region: stripPrefix(p.origins_tags?.[0]),
    age_years: null,
    image_url: p.image_front_url || p.image_url || null,
  };
}

async function fetchPage(page: number): Promise<{ products: OffProduct[]; count: number }> {
  const url = new URL(BASE);
  url.searchParams.set("categories_tags", "en:spirits");
  url.searchParams.set("fields", FIELDS);
  url.searchParams.set("page_size", String(PAGE_SIZE));
  url.searchParams.set("page", String(page));

  let lastErr: unknown = null;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": "spirits-best/0.1 (patrick.hulin@gmail.com)",
        },
      });
      if (res.ok) {
        const json = (await res.json()) as { products?: OffProduct[]; count?: number };
        return { products: json.products ?? [], count: json.count ?? 0 };
      }
      // Retry on 429/5xx, fail fast on 4xx.
      if (res.status !== 429 && res.status < 500) {
        throw new Error(`OFF page ${page}: ${res.status}`);
      }
      lastErr = new Error(`OFF page ${page}: ${res.status}`);
    } catch (e) {
      lastErr = e;
    }
    const backoff = Math.min(15000, 1000 * 2 ** (attempt - 1));
    process.stdout.write(`\n  retry page ${page} in ${backoff}ms (attempt ${attempt}/${MAX_RETRIES})\n`);
    await new Promise((r) => setTimeout(r, backoff));
  }
  throw lastErr ?? new Error(`OFF page ${page}: exhausted retries`);
}

async function loadExisting(): Promise<Set<string>> {
  const seen = new Set<string>();
  if (!existsSync(OUT_FILE)) return seen;
  const raw = await readFile(OUT_FILE, "utf8");
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line) as { upc?: string };
      if (obj.upc) seen.add(obj.upc);
    } catch {
      // skip malformed line; it'll get rewritten as new rows are appended
    }
  }
  return seen;
}

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  const seen = await loadExisting();
  const startCount = seen.size;
  let added = 0;
  let scanned = 0;
  let total = 0;
  let lastPage = 0;

  if (startCount > 0) {
    process.stdout.write(`resuming with ${startCount} existing records\n`);
  }

  try {
    for (let page = 1; ; page++) {
      lastPage = page;
      const { products, count } = await fetchPage(page);
      if (page === 1) total = count;
      if (products.length === 0) break;

      const batch: string[] = [];
      for (const p of products) {
        scanned++;
        const n = normalize(p);
        if (!n) continue;
        if (seen.has(n.upc)) continue;
        seen.add(n.upc);
        batch.push(JSON.stringify(n));
        added++;
      }
      if (batch.length > 0) {
        // append-then-fsync semantics on POSIX; if we crash mid-write the
        // worst case is a partial trailing line, which loadExisting tolerates.
        await appendFile(OUT_FILE, `${batch.join("\n")}\n`, "utf8");
      }

      process.stdout.write(
        `\rpage ${page}  scanned ${scanned}/${total}  added ${added}  total ${seen.size}   `,
      );
      if (page * PAGE_SIZE >= total) break;
      await new Promise((r) => setTimeout(r, PAGE_DELAY_MS));
    }
    process.stdout.write(
      `\ndone. added ${added} new records (file now ${seen.size}).\n`,
    );
  } catch (e) {
    process.stdout.write(
      `\nbailed at page ${lastPage}: ${(e as Error).message}\n` +
        `progress preserved: added ${added} this run, file now ${seen.size}.\n` +
        `re-run npm run ingest:off to continue.\n`,
    );
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

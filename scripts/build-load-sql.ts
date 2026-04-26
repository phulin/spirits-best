/**
 * Reads data/spirits-off.jsonl and emits data/load.sql with batched
 * INSERT OR IGNORE statements for the spirits and ratings tables.
 *
 *   npm run ingest:build-sql
 *   npm run ingest:load-local   # or ingest:load-remote
 */
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";

const IN_FILE = join(process.cwd(), "data", "spirits-off.jsonl");
const OUT_FILE = join(process.cwd(), "data", "load.sql");

type Row = {
  source: string;
  source_id: string;
  upc: string;
  name: string;
  brand: string | null;
  category: string | null;
  subcategory: string | null;
  abv: number | null;
  country: string | null;
  region: string | null;
  age_years: number | null;
  image_url: string | null;
};

function sqlEscape(v: string | number | null): string {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "NULL";
  return `'${v.replace(/'/g, "''")}'`;
}

function idFor(source: string, sourceId: string): string {
  return createHash("sha1").update(`${source}:${sourceId}`).digest("hex").slice(0, 24);
}

async function main() {
  const raw = await readFile(IN_FILE, "utf8");
  const rows: Row[] = raw
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row);

  const lines: string[] = [];
  lines.push("BEGIN TRANSACTION;");

  const BATCH = 100;
  for (let i = 0; i < rows.length; i += BATCH) {
    const chunk = rows.slice(i, i + BATCH);
    const values = chunk.map((r) => {
      const id = idFor(r.source, r.source_id);
      return `(${[
        sqlEscape(id),
        sqlEscape(r.upc),
        sqlEscape(r.name),
        sqlEscape(r.brand),
        sqlEscape(r.category),
        sqlEscape(r.subcategory),
        sqlEscape(r.abv),
        sqlEscape(r.country),
        sqlEscape(r.region),
        sqlEscape(r.age_years),
        sqlEscape(r.image_url),
        sqlEscape(r.source),
        sqlEscape(r.source_id),
      ].join(", ")})`;
    });
    lines.push(
      `INSERT OR IGNORE INTO spirits (id, upc, name, brand, category, subcategory, abv, country, region, age_years, image_url, source, source_id) VALUES\n${values.join(",\n")};`,
    );
    const ratingValues = chunk.map((r) => {
      const id = idFor(r.source, r.source_id);
      return `(${sqlEscape(id)})`;
    });
    lines.push(
      `INSERT OR IGNORE INTO ratings (spirit_id) VALUES\n${ratingValues.join(",\n")};`,
    );
  }

  lines.push("COMMIT;");
  await writeFile(OUT_FILE, lines.join("\n") + "\n", "utf8");
  console.log(`wrote ${rows.length} spirits to ${OUT_FILE}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

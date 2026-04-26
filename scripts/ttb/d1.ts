// Idempotent D1 sink for the TTB ingester.
//
// Targets are configured via INGEST_TARGETS (comma-separated):
//   jsonl       — append to data/*.jsonl  (always on; legacy behaviour)
//   d1-local    — open the wrangler-managed local sqlite file via node:sqlite
//   d1-remote   — POST to the Cloudflare D1 REST API
//
// All writes are idempotent: PK on ttb_id with ON CONFLICT DO UPDATE for
// summary + detail; (ttb_id,url) PK with delete-then-insert per detail for
// images so removed labels don't linger.

import { existsSync, readFileSync, statSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import type { DetailRecord, SummaryRow } from "./types.ts";

export type IngestTarget = "jsonl" | "d1-local" | "d1-remote";

export interface D1Sink {
  upsertSummaries(rows: SummaryRow[]): Promise<void>;
  upsertDetail(rec: DetailRecord): Promise<void>;
  describe(): string;
  close?(): void;
}

const SUMMARY_UPSERT_SQL = `
INSERT INTO ttb_cola_summary
  (ttb_id, permit_no, serial_no, completed_date, fanciful_name, brand_name,
   origin_code, origin_desc, class_type_code, class_type_desc, detail_url, ingested_at)
VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
ON CONFLICT(ttb_id) DO UPDATE SET
  permit_no = excluded.permit_no,
  serial_no = excluded.serial_no,
  completed_date = excluded.completed_date,
  fanciful_name = excluded.fanciful_name,
  brand_name = excluded.brand_name,
  origin_code = excluded.origin_code,
  origin_desc = excluded.origin_desc,
  class_type_code = excluded.class_type_code,
  class_type_desc = excluded.class_type_desc,
  detail_url = excluded.detail_url,
  ingested_at = excluded.ingested_at
`;

const DETAIL_UPSERT_SQL = `
INSERT INTO ttb_cola_detail
  (ttb_id, status, vendor_code, serial_no, class_type, origin, brand_name,
   fanciful_name, type_of_application, for_sale_in, total_bottle_capacity,
   wine_vintage, formula, approval_date, qualifications, plant_permit_no,
   plant_name, plant_address, plant_other, contact_name, contact_phone,
   contact_fax, fetched_at, ingested_at)
VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
ON CONFLICT(ttb_id) DO UPDATE SET
  status = excluded.status,
  vendor_code = excluded.vendor_code,
  serial_no = excluded.serial_no,
  class_type = excluded.class_type,
  origin = excluded.origin,
  brand_name = excluded.brand_name,
  fanciful_name = excluded.fanciful_name,
  type_of_application = excluded.type_of_application,
  for_sale_in = excluded.for_sale_in,
  total_bottle_capacity = excluded.total_bottle_capacity,
  wine_vintage = excluded.wine_vintage,
  formula = excluded.formula,
  approval_date = excluded.approval_date,
  qualifications = excluded.qualifications,
  plant_permit_no = excluded.plant_permit_no,
  plant_name = excluded.plant_name,
  plant_address = excluded.plant_address,
  plant_other = excluded.plant_other,
  contact_name = excluded.contact_name,
  contact_phone = excluded.contact_phone,
  contact_fax = excluded.contact_fax,
  fetched_at = excluded.fetched_at,
  ingested_at = excluded.ingested_at
`;

const IMAGE_DELETE_SQL = `DELETE FROM ttb_cola_image WHERE ttb_id = ?`;
const IMAGE_INSERT_SQL = `
INSERT INTO ttb_cola_image (ttb_id, url, image_type, dimensions, alt)
VALUES (?,?,?,?,?)
ON CONFLICT(ttb_id, url) DO UPDATE SET
  image_type = excluded.image_type,
  dimensions = excluded.dimensions,
  alt = excluded.alt
`;

function summaryParams(r: SummaryRow): unknown[] {
  return [
    r.ttb_id, r.permit_no, r.serial_no, r.completed_date, r.fanciful_name,
    r.brand_name, r.origin_code, r.origin_desc, r.class_type_code,
    r.class_type_desc, r.detail_url, Date.now(),
  ];
}

function detailParams(r: DetailRecord): unknown[] {
  const fetched = Date.parse(r.fetched_at) || Date.now();
  return [
    r.ttb_id, r.status, r.vendor_code, r.serial_no, r.class_type, r.origin,
    r.brand_name, r.fanciful_name, r.type_of_application, r.for_sale_in,
    r.total_bottle_capacity, r.wine_vintage, r.formula, r.approval_date,
    JSON.stringify(r.qualifications),
    r.plant_principal.permit_no, r.plant_principal.name, r.plant_principal.address,
    r.plant_other, r.contact_name, r.contact_phone, r.contact_fax,
    fetched, Date.now(),
  ];
}

// ---------- local writer (node:sqlite) ----------

export class LocalD1Sink implements D1Sink {
  private db: DatabaseSync;
  private summaryStmt: StatementSync;
  private detailStmt: StatementSync;
  private imgDelStmt: StatementSync;
  private imgInsStmt: StatementSync;

  constructor(public readonly path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.summaryStmt = this.db.prepare(SUMMARY_UPSERT_SQL);
    this.detailStmt = this.db.prepare(DETAIL_UPSERT_SQL);
    this.imgDelStmt = this.db.prepare(IMAGE_DELETE_SQL);
    this.imgInsStmt = this.db.prepare(IMAGE_INSERT_SQL);
  }

  async upsertSummaries(rows: SummaryRow[]): Promise<void> {
    if (rows.length === 0) return;
    const tx = this.db.prepare("BEGIN");
    const commit = this.db.prepare("COMMIT");
    const rollback = this.db.prepare("ROLLBACK");
    tx.run();
    try {
      for (const r of rows) this.summaryStmt.run(...summaryParams(r) as never[]);
      commit.run();
    } catch (e) {
      rollback.run();
      throw e;
    }
  }

  async upsertDetail(rec: DetailRecord): Promise<void> {
    const tx = this.db.prepare("BEGIN");
    const commit = this.db.prepare("COMMIT");
    const rollback = this.db.prepare("ROLLBACK");
    tx.run();
    try {
      this.detailStmt.run(...detailParams(rec) as never[]);
      this.imgDelStmt.run(rec.ttb_id);
      for (const img of rec.images) {
        this.imgInsStmt.run(
          rec.ttb_id, img.url, img.image_type, img.dimensions, img.alt,
        );
      }
      commit.run();
    } catch (e) {
      rollback.run();
      throw e;
    }
  }

  describe(): string {
    return `d1-local(${this.path})`;
  }

  close(): void {
    this.db.close();
  }
}

// ---------- remote writer (Cloudflare REST API) ----------

export class RemoteD1Sink implements D1Sink {
  constructor(
    private accountId: string,
    private databaseId: string,
    private apiToken: string,
  ) {}

  private async query(sql: string, params: unknown[]): Promise<void> {
    const r = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${this.accountId}/d1/database/${this.databaseId}/query`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ sql, params }),
      },
    );
    if (!r.ok) throw new Error(`d1-remote ${r.status}: ${await r.text()}`);
    const json = (await r.json()) as { success?: boolean; errors?: { message: string }[] };
    if (!json.success) throw new Error(`d1-remote: ${(json.errors ?? []).map((e) => e.message).join("; ")}`);
  }

  async upsertSummaries(rows: SummaryRow[]): Promise<void> {
    // chunk rows into multi-statement bodies; D1 REST supports `;`-separated
    // but parameters apply to the whole batch, so we just loop one at a time —
    // small extra latency in exchange for simpler semantics.
    for (const r of rows) await this.query(SUMMARY_UPSERT_SQL, summaryParams(r));
  }

  async upsertDetail(rec: DetailRecord): Promise<void> {
    await this.query(DETAIL_UPSERT_SQL, detailParams(rec));
    await this.query(IMAGE_DELETE_SQL, [rec.ttb_id]);
    for (const img of rec.images) {
      await this.query(IMAGE_INSERT_SQL, [
        rec.ttb_id, img.url, img.image_type, img.dimensions, img.alt,
      ]);
    }
  }

  describe(): string {
    return `d1-remote(${this.databaseId.slice(0, 8)}…)`;
  }
}

// ---------- multi sink ----------

export class MultiSink implements D1Sink {
  constructor(public readonly sinks: D1Sink[]) {}
  async upsertSummaries(rows: SummaryRow[]): Promise<void> {
    for (const s of this.sinks) await s.upsertSummaries(rows);
  }
  async upsertDetail(rec: DetailRecord): Promise<void> {
    for (const s of this.sinks) await s.upsertDetail(rec);
  }
  describe(): string {
    return this.sinks.map((s) => s.describe()).join(" + ") || "(none)";
  }
  close(): void {
    for (const s of this.sinks) s.close?.();
  }
}

// ---------- discovery + factory ----------

const WRANGLER_D1_DIR = join(
  process.cwd(),
  ".wrangler/state/v3/d1/miniflare-D1DatabaseObject",
);

export async function findLocalD1Path(): Promise<string | null> {
  const override = process.env.TTB_LOCAL_D1_PATH;
  if (override) return existsSync(override) ? override : null;
  if (!existsSync(WRANGLER_D1_DIR)) return null;
  const entries = (await readdir(WRANGLER_D1_DIR))
    .filter((f) => f.endsWith(".sqlite") && f !== "metadata.sqlite")
    .map((f) => join(WRANGLER_D1_DIR, f));
  if (entries.length === 0) return null;
  // Pick the file whose schema includes our migrations table; among matches,
  // prefer the most recently modified (the active dev DB).
  const scored = entries
    .map((p) => {
      const db = new DatabaseSync(p, { readOnly: true });
      const hasMig = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='d1_migrations'").all().length > 0;
      db.close();
      return { p, ok: hasMig, mtime: statSync(p).mtimeMs };
    })
    .filter((x) => x.ok)
    // Pick the most-recently-touched file. The vite-plugin miniflare instance
    // and the wrangler CLI use different sqlite files; the recent one is the
    // one the dev worker is actually reading from. The ingester then applies
    // any pending migrations itself so we don't depend on `wrangler d1 migrate`
    // having hit the same file.
    .sort((a, b) => b.mtime - a.mtime);
  return scored[0]?.p ?? null;
}

const DRIZZLE_DIR = join(process.cwd(), "drizzle");

// Apply any drizzle/*.sql migrations not yet recorded in d1_migrations on the
// given sqlite file. Mirrors `wrangler d1 migrate` semantics: each file is run
// in a single transaction, then its name is appended to d1_migrations.
export async function applyPendingMigrations(path: string): Promise<string[]> {
  if (!existsSync(DRIZZLE_DIR)) return [];
  const files = (await readdir(DRIZZLE_DIR))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE IF NOT EXISTS d1_migrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE,
    applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
  )`);
  const applied = new Set(
    db.prepare("SELECT name FROM d1_migrations").all().map((r) => (r as { name: string }).name),
  );
  const ran: string[] = [];
  try {
    for (const f of files) {
      if (applied.has(f)) continue;
      const sql = await readFile(join(DRIZZLE_DIR, f), "utf8");
      // drizzle uses `--> statement-breakpoint` to separate statements
      const statements = sql
        .split(/-->\s*statement-breakpoint/)
        .map((s) => s.trim())
        .filter(Boolean);
      db.exec("BEGIN");
      try {
        for (const s of statements) db.exec(s);
        db.prepare("INSERT INTO d1_migrations (name) VALUES (?)").run(f);
        db.exec("COMMIT");
        ran.push(f);
      } catch (e) {
        db.exec("ROLLBACK");
        throw new Error(`failed migration ${f}: ${(e as Error).message}`);
      }
    }
  } finally {
    db.close();
  }
  return ran;
}

function readWranglerDatabaseId(): string | null {
  try {
    const txt = readFileSync(join(process.cwd(), "wrangler.toml"), "utf8");
    const m = /database_id\s*=\s*"([^"]+)"/.exec(txt);
    return m?.[1] ?? null;
  } catch {
    return null;
  }
}

export async function buildSink(): Promise<{ sink: D1Sink; targets: IngestTarget[]; warnings: string[] }> {
  const raw = process.env.INGEST_TARGETS ?? "jsonl,d1-local";
  const requested = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean) as IngestTarget[];
  const sinks: D1Sink[] = [];
  const targets: IngestTarget[] = [];
  const warnings: string[] = [];

  if (requested.includes("d1-local")) {
    const path = await findLocalD1Path();
    if (!path) {
      warnings.push("d1-local requested but no local sqlite found — run `npm run dev` once to initialise it");
    } else {
      try {
        const ran = await applyPendingMigrations(path);
        if (ran.length > 0) warnings.push(`auto-applied ${ran.length} pending migration(s) on ${path}: ${ran.join(", ")}`);
      } catch (e) {
        warnings.push(`migration error on ${path}: ${(e as Error).message}`);
      }
      sinks.push(new LocalD1Sink(path));
      targets.push("d1-local");
    }
  }

  if (requested.includes("d1-remote")) {
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
    const apiToken = process.env.CLOUDFLARE_API_TOKEN;
    const databaseId = process.env.D1_DATABASE_ID ?? readWranglerDatabaseId();
    if (!accountId || !apiToken || !databaseId) {
      warnings.push("d1-remote requested but CLOUDFLARE_ACCOUNT_ID / CLOUDFLARE_API_TOKEN / D1_DATABASE_ID not all set");
    } else {
      sinks.push(new RemoteD1Sink(accountId, databaseId, apiToken));
      targets.push("d1-remote");
    }
  }

  if (requested.includes("jsonl")) targets.push("jsonl");

  return { sink: new MultiSink(sinks), targets, warnings };
}

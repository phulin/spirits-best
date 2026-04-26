import { sql } from "drizzle-orm";
import { sqliteTable, text, integer, real, index, uniqueIndex } from "drizzle-orm/sqlite-core";

export const spirits = sqliteTable(
  "spirits",
  {
    id: text("id").primaryKey(),
    upc: text("upc"),
    name: text("name").notNull(),
    brand: text("brand"),
    distillery: text("distillery"),
    category: text("category"),
    subcategory: text("subcategory"),
    abv: real("abv"),
    country: text("country"),
    region: text("region"),
    ageYears: real("age_years"),
    imageUrl: text("image_url"),
    source: text("source"),
    sourceId: text("source_id"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => ({
    upcIdx: uniqueIndex("spirits_upc_idx").on(t.upc),
    categoryIdx: index("spirits_category_idx").on(t.category),
  }),
);

export const spiritAliases = sqliteTable(
  "spirit_aliases",
  {
    id: text("id").primaryKey(),
    spiritId: text("spirit_id")
      .notNull()
      .references(() => spirits.id, { onDelete: "cascade" }),
    altUpc: text("alt_upc"),
    altName: text("alt_name"),
  },
  (t) => ({
    spiritIdx: index("spirit_aliases_spirit_idx").on(t.spiritId),
    altUpcIdx: index("spirit_aliases_alt_upc_idx").on(t.altUpc),
  }),
);

export const ratings = sqliteTable("ratings", {
  spiritId: text("spirit_id")
    .primaryKey()
    .references(() => spirits.id, { onDelete: "cascade" }),
  elo: real("elo").notNull().default(1500),
  nBattles: integer("n_battles").notNull().default(0),
  lastBattleAt: integer("last_battle_at", { mode: "timestamp_ms" }),
});

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  kind: text("kind", { enum: ["device", "account"] }).notNull().default("device"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`),
});

export const battles = sqliteTable(
  "battles",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    leftId: text("left_id")
      .notNull()
      .references(() => spirits.id, { onDelete: "cascade" }),
    rightId: text("right_id")
      .notNull()
      .references(() => spirits.id, { onDelete: "cascade" }),
    winnerId: text("winner_id").references(() => spirits.id, { onDelete: "cascade" }),
    shownAt: integer("shown_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    decidedAt: integer("decided_at", { mode: "timestamp_ms" }),
    leftEloBefore: real("left_elo_before"),
    rightEloBefore: real("right_elo_before"),
    kFactor: real("k_factor"),
  },
  (t) => ({
    userIdx: index("battles_user_idx").on(t.userId),
    decidedIdx: index("battles_decided_idx").on(t.decidedAt),
  }),
);

export const contributions = sqliteTable(
  "contributions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    spiritId: text("spirit_id")
      .notNull()
      .references(() => spirits.id, { onDelete: "cascade" }),
    field: text("field").notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value"),
    status: text("status", { enum: ["pending", "accepted", "rejected"] })
      .notNull()
      .default("pending"),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
  },
  (t) => ({
    spiritIdx: index("contributions_spirit_idx").on(t.spiritId),
    statusIdx: index("contributions_status_idx").on(t.status),
  }),
);

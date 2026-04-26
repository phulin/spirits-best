import { Hono } from "hono";
import { sql, eq, desc, gte, and } from "drizzle-orm";
import { getDb } from "../db/client";
import { spirits, ratings } from "../db/schema";
import type { AppEnv } from "../bindings";

export const leaderboardRoutes = new Hono<AppEnv>();

leaderboardRoutes.get("/", async (c) => {
  const db = getDb(c.env.DB);
  const category = c.req.query("category");
  const defaultMinBattles = c.env.ENVIRONMENT === "production" ? 10 : 1;
  const minBattles = Number(c.req.query("min_battles") ?? defaultMinBattles);
  const limit = Math.min(Number(c.req.query("limit") ?? 50), 200);

  const conditions = [gte(ratings.nBattles, minBattles)];
  if (category) conditions.push(eq(spirits.category, category));

  const rows = await db
    .select({
      id: spirits.id,
      name: spirits.name,
      brand: spirits.brand,
      category: spirits.category,
      abv: spirits.abv,
      country: spirits.country,
      imageUrl: spirits.imageUrl,
      elo: ratings.elo,
      nBattles: ratings.nBattles,
    })
    .from(ratings)
    .innerJoin(spirits, eq(spirits.id, ratings.spiritId))
    .where(and(...conditions))
    .orderBy(desc(ratings.elo))
    .limit(limit);

  return c.json({ rows });
});

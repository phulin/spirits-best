import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { getDb } from "../db/client";
import { battles } from "../db/schema";
import type { AppEnv } from "../bindings";

export const pairRoutes = new Hono<AppEnv>();

/**
 * v1: random distinct pair, optional category filter. Phase 4 will swap
 * in skill/cold-start/personalization.
 */
pairRoutes.get("/", async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get("userId");
  const category = c.req.query("category");

  const where = category
    ? sql`WHERE category = ${category}`
    : sql``;

  // Two independent random picks; if they collide, retry once.
  const pickOne = async (excludeId?: string) => {
    const exclude = excludeId
      ? sql`AND id != ${excludeId}`
      : sql``;
    const rows = await db.all<{
      id: string;
      name: string;
      brand: string | null;
      category: string | null;
      abv: number | null;
      country: string | null;
      image_url: string | null;
    }>(sql`
      SELECT s.id, s.name, s.brand, s.category, s.abv, s.country, s.image_url
      FROM spirits s
      ${where} ${exclude}
      ORDER BY RANDOM()
      LIMIT 1
    `);
    return rows[0] ?? null;
  };

  const left = await pickOne();
  if (!left) return c.json({ error: "no_spirits" }, 404);
  const right = await pickOne(left.id);
  if (!right) return c.json({ error: "no_pair" }, 404);

  const battleId = nanoid(21);
  await db.insert(battles).values({
    id: battleId,
    userId,
    leftId: left.id,
    rightId: right.id,
  });

  return c.json({ battleId, left, right });
});

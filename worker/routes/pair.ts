import { Hono } from "hono";
import { nanoid } from "nanoid";
import { getDb } from "../db/client";
import { battles } from "../db/schema";
import type { AppEnv } from "../bindings";

type PickRow = {
  id: string;
  name: string;
  brand: string | null;
  category: string | null;
  abv: number | null;
  country: string | null;
  image_url: string | null;
};

export const pairRoutes = new Hono<AppEnv>();

/**
 * v1: random distinct pair, optional category filter. Phase 4 will swap
 * in skill / cold-start / personalization.
 */
pairRoutes.get("/", async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get("userId");
  const category = c.req.query("category");

  async function pickOne(excludeId?: string): Promise<PickRow | null> {
    const where: string[] = [];
    const binds: unknown[] = [];
    if (category) {
      where.push("category = ?");
      binds.push(category);
    }
    if (excludeId) {
      where.push("id != ?");
      binds.push(excludeId);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const sqlText = `
      SELECT id, name, brand, category, abv, country, image_url
      FROM spirits
      ${whereSql}
      ORDER BY RANDOM()
      LIMIT 1
    `;
    const stmt = c.env.DB.prepare(sqlText);
    const bound = binds.length > 0 ? stmt.bind(...binds) : stmt;
    return (await bound.first<PickRow>()) ?? null;
  }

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

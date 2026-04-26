import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { spirits, ratings } from "../db/schema";
import type { AppEnv } from "../bindings";

export const spiritsRoutes = new Hono<AppEnv>();

spiritsRoutes.get("/:id", async (c) => {
  const db = getDb(c.env.DB);
  const id = c.req.param("id");
  const row = await db
    .select()
    .from(spirits)
    .leftJoin(ratings, eq(ratings.spiritId, spirits.id))
    .where(eq(spirits.id, id))
    .limit(1);
  if (row.length === 0) return c.json({ error: "not_found" }, 404);
  const r = row[0]!;
  return c.json({ ...r.spirits, rating: r.ratings });
});

spiritsRoutes.get("/by-upc/:upc", async (c) => {
  const db = getDb(c.env.DB);
  const upc = c.req.param("upc");
  if (!/^\d{8,14}$/.test(upc)) return c.json({ error: "invalid_upc" }, 400);
  const row = await db
    .select()
    .from(spirits)
    .leftJoin(ratings, eq(ratings.spiritId, spirits.id))
    .where(eq(spirits.upc, upc))
    .limit(1);
  if (row.length === 0) return c.json({ error: "not_found" }, 404);
  const r = row[0]!;
  return c.json({ ...r.spirits, rating: r.ratings });
});

import type { Context, MiddlewareHandler } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { nanoid } from "nanoid";
import { eq } from "drizzle-orm";
import { getDb } from "../db/client";
import { users } from "../db/schema";
import type { Bindings } from "../bindings";

const COOKIE = "sb_uid";
const ONE_YEAR = 60 * 60 * 24 * 365;

export type SessionVars = { userId: string };

export const sessionMiddleware: MiddlewareHandler<{
  Bindings: Bindings;
  Variables: SessionVars;
}> = async (c, next) => {
  let id = getCookie(c, COOKIE);
  if (!id) {
    id = nanoid(21);
    await ensureUser(c, id);
    setCookie(c, COOKIE, id, {
      path: "/",
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      maxAge: ONE_YEAR,
    });
  } else {
    // Lazy upsert: if cookie exists but row doesn't (DB wiped), re-create.
    await ensureUser(c, id);
  }
  c.set("userId", id);
  await next();
};

async function ensureUser(
  c: Context<{ Bindings: Bindings; Variables: SessionVars }>,
  id: string,
): Promise<void> {
  const db = getDb(c.env.DB);
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, id))
    .limit(1);
  if (existing.length === 0) {
    await db.insert(users).values({ id, kind: "device" }).onConflictDoNothing();
  }
}

import { Hono } from "hono";
import { eq, inArray } from "drizzle-orm";
import { getDb } from "../db/client";
import { battles, ratings } from "../db/schema";
import { DEFAULT_ELO, DEFAULT_K, updateElo } from "../elo";
import type { AppEnv } from "../bindings";

export const battlesRoutes = new Hono<AppEnv>();

battlesRoutes.post("/:id", async (c) => {
  const db = getDb(c.env.DB);
  const userId = c.get("userId");
  const battleId = c.req.param("id");
  const body = await c.req
    .json<{ winner?: "left" | "right" | "skip" }>()
    .catch(() => ({}) as { winner?: "left" | "right" | "skip" });
  const winner = body.winner;
  if (winner !== "left" && winner !== "right" && winner !== "skip") {
    return c.json({ error: "invalid_winner" }, 400);
  }

  const battleRows = await db.select().from(battles).where(eq(battles.id, battleId)).limit(1);
  const battle = battleRows[0];
  if (!battle) return c.json({ error: "not_found" }, 404);
  if (battle.userId !== userId) return c.json({ error: "forbidden" }, 403);
  if (battle.decidedAt) {
    return c.json({ ok: true, alreadyDecided: true });
  }

  if (winner === "skip") {
    await db
      .update(battles)
      .set({ decidedAt: new Date(), winnerId: null })
      .where(eq(battles.id, battleId));
    return c.json({ ok: true, skipped: true });
  }

  const ratingRows = await db
    .select()
    .from(ratings)
    .where(inArray(ratings.spiritId, [battle.leftId, battle.rightId]));
  const map = new Map(ratingRows.map((r) => [r.spiritId, r]));
  const leftElo = map.get(battle.leftId)?.elo ?? DEFAULT_ELO;
  const rightElo = map.get(battle.rightId)?.elo ?? DEFAULT_ELO;
  const next = updateElo(leftElo, rightElo, winner, DEFAULT_K);
  const winnerId = winner === "left" ? battle.leftId : battle.rightId;
  const now = new Date();

  await db.batch([
    db
      .insert(ratings)
      .values({
        spiritId: battle.leftId,
        elo: next.left,
        nBattles: 1,
        lastBattleAt: now,
      })
      .onConflictDoUpdate({
        target: ratings.spiritId,
        set: {
          elo: next.left,
          nBattles: (map.get(battle.leftId)?.nBattles ?? 0) + 1,
          lastBattleAt: now,
        },
      }),
    db
      .insert(ratings)
      .values({
        spiritId: battle.rightId,
        elo: next.right,
        nBattles: 1,
        lastBattleAt: now,
      })
      .onConflictDoUpdate({
        target: ratings.spiritId,
        set: {
          elo: next.right,
          nBattles: (map.get(battle.rightId)?.nBattles ?? 0) + 1,
          lastBattleAt: now,
        },
      }),
    db
      .update(battles)
      .set({
        winnerId,
        decidedAt: now,
        leftEloBefore: leftElo,
        rightEloBefore: rightElo,
        kFactor: DEFAULT_K,
      })
      .where(eq(battles.id, battleId)),
  ]);

  return c.json({
    ok: true,
    leftElo: next.left,
    rightElo: next.right,
  });
});

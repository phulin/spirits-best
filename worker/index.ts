import { Hono } from "hono";
import type { AppEnv, Bindings } from "./bindings";
import { sessionMiddleware } from "./auth/session";
import { spiritsRoutes } from "./routes/spirits";
import { pairRoutes } from "./routes/pair";
import { battlesRoutes } from "./routes/battles";
import { leaderboardRoutes } from "./routes/leaderboard";

const app = new Hono<AppEnv>().basePath("/api");

app.get("/health", async (c) => {
  let db: "ok" | "error" = "ok";
  try {
    await c.env.DB.prepare("SELECT 1").first();
  } catch {
    db = "error";
  }
  return c.json({ ok: db === "ok", db, ts: new Date().toISOString() });
});

app.use("/pair", sessionMiddleware);
app.use("/pair/*", sessionMiddleware);
app.use("/battles/*", sessionMiddleware);

app.route("/spirits", spiritsRoutes);
app.route("/pair", pairRoutes);
app.route("/battles", battlesRoutes);
app.route("/leaderboard", leaderboardRoutes);

app.notFound((c) => c.json({ error: "not_found" }, 404));

export default {
  fetch(req: Request, env: Bindings, ctx: ExecutionContext) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/api/")) {
      return app.fetch(req, env, ctx);
    }
    return env.ASSETS.fetch(req);
  },
} satisfies ExportedHandler<Bindings>;

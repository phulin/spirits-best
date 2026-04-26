import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import {
  cancelJob, defaultLastMonth, enqueueDetailJob, enqueueSummaryJob,
} from "./jobs.ts";
import { flushState, loadState } from "./state.ts";
import { renderDashboard } from "./dashboard.ts";
import type { State } from "./types.ts";

type Handler = (req: IncomingMessage, res: ServerResponse, url: URL) => Promise<void> | void;

let ingestTargets: { targets: string[]; warnings: string[]; description: string } = {
  targets: [],
  warnings: [],
  description: "(none)",
};
export function setIngestTargets(t: typeof ingestTargets): void {
  ingestTargets = t;
}

function send(res: ServerResponse, status: number, body: string, contentType = "text/plain"): void {
  res.statusCode = status;
  res.setHeader("Content-Type", contentType);
  res.end(body);
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  send(res, status, JSON.stringify(value, null, 2), "application/json");
}

async function readJson<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  if (chunks.length === 0) return {} as T;
  return JSON.parse(Buffer.concat(chunks).toString("utf8")) as T;
}

function isoOrNull(v: unknown): string | null {
  if (typeof v !== "string") return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

export function buildCoverage(state: State): {
  summary: {
    days: { date: string; status: string; expected: number; captured: number; lastError?: string }[];
    rangeFrom: string | null;
    rangeTo: string | null;
    totalDays: number;
    completeDays: number;
    failedDays: number;
    totalCaptured: number;
  };
  details: {
    summaryTotal: number;
    detailsComplete: number;
    detailsFailed: number;
    detailsPending: number;
    coverageBySummaryDate: { date: string; total: number; complete: number; failed: number }[];
  };
  failures: { kind: string; message: string; count: number; lastAt: string }[];
} {
  const days = Object.entries(state.summaries)
    .map(([date, d]) => ({
      date,
      status: d.status,
      expected: d.expected,
      captured: d.captured,
      lastError: d.lastError,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const completeDays = days.filter((d) => d.status === "complete").length;
  const failedDays = days.filter((d) => d.status === "failed").length;
  const totalCaptured = days.reduce((acc, d) => acc + d.captured, 0);
  const rangeFrom = days[0]?.date ?? null;
  const rangeTo = days[days.length - 1]?.date ?? null;

  const detailEntries = Object.values(state.details);
  const detailsComplete = detailEntries.filter((d) => d.status === "complete").length;
  const detailsFailed = detailEntries.filter((d) => d.status === "failed").length;
  const detailsPending = totalCaptured - detailsComplete - detailsFailed;

  // Failure aggregation: bucket by error message + kind
  const buckets = new Map<string, { kind: string; message: string; count: number; lastAt: string }>();
  for (const f of state.failures) {
    const key = `${f.kind}::${f.message}`;
    const b = buckets.get(key);
    if (b) {
      b.count++;
      if (f.at > b.lastAt) b.lastAt = f.at;
    } else {
      buckets.set(key, { kind: f.kind, message: f.message, count: 1, lastAt: f.at });
    }
  }
  const failureSummary = Array.from(buckets.values()).sort((a, b) => b.count - a.count);

  return {
    summary: {
      days,
      rangeFrom,
      rangeTo,
      totalDays: days.length,
      completeDays,
      failedDays,
      totalCaptured,
    },
    details: {
      summaryTotal: totalCaptured,
      detailsComplete,
      detailsFailed,
      detailsPending: Math.max(0, detailsPending),
      coverageBySummaryDate: [],
    },
    failures: failureSummary,
  };
}

const routes: Array<{ method: string; pattern: RegExp; handler: Handler }> = [
  {
    method: "GET",
    pattern: /^\/$/,
    handler: async (_req, res) => {
      const state = await loadState();
      send(res, 200, renderDashboard(state, buildCoverage(state)), "text/html; charset=utf-8");
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/state$/,
    handler: async (_req, res) => {
      sendJson(res, 200, await loadState());
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/coverage$/,
    handler: async (_req, res) => {
      const state = await loadState();
      sendJson(res, 200, { ...buildCoverage(state), targets: ingestTargets });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/failures$/,
    handler: async (_req, res) => {
      const state = await loadState();
      sendJson(res, 200, state.failures);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/jobs$/,
    handler: async (_req, res) => {
      const state = await loadState();
      sendJson(res, 200, state.jobs);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/ingest\/summaries$/,
    handler: async (req, res) => {
      const body = await readJson<{ from?: string; to?: string; retryFailed?: boolean }>(req);
      const def = defaultLastMonth();
      const from = isoOrNull(body.from) ?? def.from;
      const to = isoOrNull(body.to) ?? def.to;
      if (to < from) return sendJson(res, 400, { error: "to must be >= from" });
      const job = await enqueueSummaryJob({ from, to, retryFailed: !!body.retryFailed });
      sendJson(res, 202, job);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/ingest\/details$/,
    handler: async (req, res) => {
      const body = await readJson<{ since?: string; limit?: number; retryFailed?: boolean }>(req);
      const since = isoOrNull(body.since);
      const limit = typeof body.limit === "number" && body.limit > 0 ? body.limit : null;
      const job = await enqueueDetailJob({ since, limit, retryFailed: !!body.retryFailed });
      sendJson(res, 202, job);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/jobs\/([^/]+)\/cancel$/,
    handler: async (_req, res, url) => {
      const id = url.pathname.split("/")[3];
      const ok = cancelJob(id);
      sendJson(res, ok ? 200 : 404, { ok });
    },
  },
];

export function startServer(port: number): void {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", `http://localhost:${port}`);
      const route = routes.find(
        (r) => r.method === req.method && r.pattern.test(url.pathname),
      );
      if (!route) return send(res, 404, "not found");
      await route.handler(req, res, url);
    } catch (e) {
      sendJson(res, 500, { error: (e as Error).message });
    }
  });
  server.listen(port, () => {
    process.stdout.write(`ttb ingester listening on http://localhost:${port}\n`);
  });
  const onShutdown = async () => {
    process.stdout.write("\nshutting down, flushing state...\n");
    await flushState();
    process.exit(0);
  };
  process.on("SIGINT", onShutdown);
  process.on("SIGTERM", onShutdown);
}

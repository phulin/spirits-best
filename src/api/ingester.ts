// Client for the local TTB ingester service. In dev, requests are proxied
// to http://localhost:8788 by vite (see vite.config.ts). In production the
// /ingest page is degraded — there's no ingester running there.

const BASE = "/ingester";

export type DayState = {
  status: "pending" | "in_progress" | "complete" | "failed";
  expected: number;
  captured: number;
  attempts: number;
  lastAttemptAt?: string;
  lastError?: string;
  completedAt?: string;
};

export type Job = {
  id: string;
  kind: "summary" | "detail";
  params: Record<string, unknown>;
  status: "queued" | "running" | "done" | "failed" | "cancelled";
  enqueuedAt: string;
  startedAt?: string;
  finishedAt?: string;
  message: string;
  progress: { processed: number; total: number; added: number };
  error?: string;
  cancelRequested: boolean;
};

export type FailureBucket = {
  kind: string;
  message: string;
  count: number;
  lastAt: string;
};

export type Coverage = {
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
  };
  failures: FailureBucket[];
  targets?: { targets: string[]; warnings: string[]; description: string };
};

export type State = {
  version: 1;
  summaries: Record<string, DayState>;
  details: Record<string, { status: string; attempts: number; lastError?: string }>;
  jobs: Job[];
  failures: { at: string; kind: string; target: string; message: string }[];
};

async function jget<T>(path: string): Promise<T> {
  const r = await fetch(`${BASE}${path}`);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json() as Promise<T>;
}

async function jpost<T>(path: string, body: unknown): Promise<T> {
  const r = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json() as Promise<T>;
}

export const ingester = {
  state: () => jget<State>("/api/state"),
  coverage: () => jget<Coverage>("/api/coverage"),
  jobs: () => jget<Job[]>("/api/jobs"),
  enqueueSummary: (p: { from: string; to: string; retryFailed: boolean }) =>
    jpost<Job>("/api/ingest/summaries", p),
  enqueueDetail: (p: { since?: string; limit?: number; retryFailed: boolean }) =>
    jpost<Job>("/api/ingest/details", p),
  cancel: (id: string) => jpost<{ ok: boolean }>(`/api/jobs/${id}/cancel`, {}),
};

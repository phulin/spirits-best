import { randomUUID } from "node:crypto";
import {
  CookieJar, DETAIL_URL, NEXT_PAGE, PRINT_URL, SEARCH_PAGE, SEARCH_PROCESS,
  rateLimiter, ttbFetch,
} from "./client.ts";
import type { D1Sink } from "./d1.ts";
import {
  hasNextPage, parseDetail, parsePrintableImages, parseSearchRows,
  parseSearchSummary,
} from "./parse.ts";
import {
  appendDetail, appendSummary, iterSummaryRows, loadState, recordFailure,
  scheduleSave, setDay, setDetail, trimJobs,
} from "./state.ts";
import type {
  DetailJobParams, Job, State, SummaryJobParams,
} from "./types.ts";

// A single worker drains the queue serially. We don't run concurrent jobs
// because the rate limiter is global anyway and TTB sessions are per-day.
const queue: Job[] = [];
let workerRunning = false;

let sink: D1Sink | null = null;
export function setSink(s: D1Sink): void { sink = s; }
export function getSink(): D1Sink | null { return sink; }

export async function enqueueSummaryJob(params: SummaryJobParams): Promise<Job> {
  const state = await loadState();
  const job: Job = {
    id: randomUUID(),
    kind: "summary",
    params,
    status: "queued",
    enqueuedAt: new Date().toISOString(),
    message: "queued",
    progress: { processed: 0, total: dateRange(params.from, params.to).length, added: 0 },
    cancelRequested: false,
  };
  state.jobs.unshift(job);
  trimJobs(state);
  scheduleSave();
  queue.push(job);
  startWorker();
  return job;
}

export async function enqueueDetailJob(params: DetailJobParams): Promise<Job> {
  const state = await loadState();
  const job: Job = {
    id: randomUUID(),
    kind: "detail",
    params,
    status: "queued",
    enqueuedAt: new Date().toISOString(),
    message: "queued",
    progress: { processed: 0, total: 0, added: 0 },
    cancelRequested: false,
  };
  state.jobs.unshift(job);
  trimJobs(state);
  scheduleSave();
  queue.push(job);
  startWorker();
  return job;
}

export function cancelJob(jobId: string): boolean {
  const state = (loadStateSync()) as State | null;
  if (!state) return false;
  const job = state.jobs.find((j) => j.id === jobId);
  if (!job) return false;
  if (job.status === "queued") {
    job.status = "cancelled";
    job.finishedAt = new Date().toISOString();
    job.message = "cancelled before start";
    scheduleSave();
    return true;
  }
  if (job.status === "running") {
    job.cancelRequested = true;
    job.message = "cancellation requested";
    scheduleSave();
    return true;
  }
  return false;
}

// loadState is async, but for cancelJob we already have the in-memory state
// (it's set after the first loadState() call in the entrypoint).
let stateRef: State | null = null;
export function setStateRef(s: State): void { stateRef = s; }
function loadStateSync(): State | null { return stateRef; }

function startWorker(): void {
  if (workerRunning) return;
  workerRunning = true;
  void (async () => {
    try {
      for (let job = queue.shift(); job; job = queue.shift()) {
        if (job.status === "cancelled") continue;
        await runJob(job);
      }
    } finally {
      workerRunning = false;
    }
  })();
}

async function runJob(job: Job): Promise<void> {
  const state = await loadState();
  job.status = "running";
  job.startedAt = new Date().toISOString();
  scheduleSave();
  try {
    if (job.kind === "summary") await runSummaryJob(job, state);
    else await runDetailJob(job, state);
    job.status = job.cancelRequested ? "cancelled" : "done";
    job.message = job.status === "done" ? "complete" : "cancelled";
  } catch (e) {
    job.status = "failed";
    job.error = (e as Error).message;
    job.message = `failed: ${(e as Error).message}`;
  } finally {
    job.finishedAt = new Date().toISOString();
    scheduleSave();
  }
}

// ---------- summary job ----------

async function runSummaryJob(job: Job, state: State): Promise<void> {
  if (job.kind !== "summary") return;
  const dates = dateRange(job.params.from, job.params.to);
  job.progress.total = dates.length;
  let added = 0;
  for (const iso of dates) {
    if (job.cancelRequested) break;
    const day = state.summaries[iso];
    if (day?.status === "complete" && !job.params.retryFailed) {
      job.progress.processed++;
      job.message = `skip ${iso} (already complete)`;
      scheduleSave();
      continue;
    }
    job.message = `scraping ${iso}`;
    setDay(state, iso, {
      status: "in_progress",
      attempts: (day?.attempts ?? 0) + 1,
      lastAttemptAt: new Date().toISOString(),
    });
    try {
      const result = await scrapeDay(iso, async () => job.cancelRequested);
      if (result.cancelled) break;
      added += result.added;
      job.progress.added = added;
      setDay(state, iso, {
        status: "complete",
        expected: result.expected,
        captured: (state.summaries[iso]?.captured ?? 0) + result.added,
        completedAt: new Date().toISOString(),
        lastError: undefined,
      });
    } catch (e) {
      const msg = (e as Error).message;
      setDay(state, iso, { status: "failed", lastError: msg });
      recordFailure(state, {
        at: new Date().toISOString(),
        kind: "summary",
        target: iso,
        message: msg,
      });
    }
    job.progress.processed++;
    scheduleSave();
  }
}

async function scrapeDay(
  iso: string,
  cancelled: () => Promise<boolean>,
): Promise<{ added: number; expected: number; cancelled?: true }> {
  const jar = new CookieJar();
  await rateLimiter.gate();
  await ttbFetch(SEARCH_PAGE, { jar });

  const mdy = isoToMdy(iso);
  const body = new URLSearchParams({
    "searchCriteria.dateCompletedFrom": mdy,
    "searchCriteria.dateCompletedTo": mdy,
    "searchCriteria.productNameSearchType": "E",
    "searchCriteria.productOrFancifulName": "",
    "searchCriteria.classTypeFrom": "",
    "searchCriteria.classTypeTo": "",
    "searchCriteria.originCode": "",
  });
  await rateLimiter.gate();
  let html = await ttbFetch(SEARCH_PROCESS, {
    jar,
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });

  const summary = parseSearchSummary(html);
  if (!summary) throw new Error(`could not parse result summary for ${iso}`);

  const seenAdd = new Set<string>();
  const allRows: ReturnType<typeof parseSearchRows> = [];
  while (true) {
    if (await cancelled()) return { added: 0, expected: summary.total, cancelled: true };
    const rows = parseSearchRows(html, iso);
    for (const r of rows) {
      if (!seenAdd.has(r.ttb_id)) {
        seenAdd.add(r.ttb_id);
        allRows.push(r);
      }
    }
    if (!hasNextPage(html)) break;
    await rateLimiter.gate();
    html = await ttbFetch(NEXT_PAGE, { jar });
  }

  if (allRows.length > 0) {
    await appendSummary(allRows);
    if (sink) await sink.upsertSummaries(allRows);
  }
  return { added: allRows.length, expected: summary.total };
}

// ---------- detail job ----------

async function runDetailJob(job: Job, state: State): Promise<void> {
  if (job.kind !== "detail") return;
  // build the work list: summary rows whose ttb_id has no complete detail
  const toFetch: string[] = [];
  for await (const row of iterSummaryRows(job.params.since ?? undefined)) {
    const ds = state.details[row.ttb_id];
    if (ds?.status === "complete") continue;
    if (ds?.status === "failed" && !job.params.retryFailed) continue;
    toFetch.push(row.ttb_id);
    if (job.params.limit && toFetch.length >= job.params.limit) break;
  }
  job.progress.total = toFetch.length;
  let added = 0;
  for (const ttbId of toFetch) {
    if (job.cancelRequested) break;
    const prev = state.details[ttbId];
    setDetail(state, ttbId, {
      status: "in_progress",
      attempts: (prev?.attempts ?? 0) + 1,
      lastAttemptAt: new Date().toISOString(),
    });
    job.message = `detail ${ttbId}`;
    try {
      const jar = new CookieJar();
      await rateLimiter.gate();
      const html = await ttbFetch(DETAIL_URL(ttbId), { jar });
      const rec = parseDetail(html, ttbId);
      await rateLimiter.gate();
      const printHtml = await ttbFetch(PRINT_URL(ttbId), { jar });
      rec.images = parsePrintableImages(printHtml);
      await appendDetail(rec);
      if (sink) await sink.upsertDetail(rec);
      setDetail(state, ttbId, {
        status: "complete",
        completedAt: new Date().toISOString(),
        lastError: undefined,
      });
      added++;
      job.progress.added = added;
    } catch (e) {
      const msg = (e as Error).message;
      setDetail(state, ttbId, { status: "failed", lastError: msg });
      recordFailure(state, {
        at: new Date().toISOString(),
        kind: "detail",
        target: ttbId,
        message: msg,
      });
    }
    job.progress.processed++;
    if (job.progress.processed % 25 === 0) scheduleSave();
  }
}

// ---------- helpers ----------

export function dateRange(fromIso: string, toIso: string): string[] {
  const out: string[] = [];
  const start = Date.parse(`${fromIso}T00:00:00Z`);
  const end = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return out;
  for (let t = start; t <= end; t += 86400000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

function isoToMdy(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${m}/${d}/${y}`;
}

export function defaultLastMonth(): { from: string; to: string } {
  const today = new Date();
  const to = today.toISOString().slice(0, 10);
  const from = new Date(today.getTime() - 30 * 86400000).toISOString().slice(0, 10);
  return { from, to };
}

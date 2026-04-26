import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { dirname, join } from "node:path";
import type {
  DayState,
  DetailState,
  FailureEvent,
  Job,
  State,
  SummaryRow,
} from "./types.ts";

export const DATA_DIR = join(process.cwd(), "data");
export const SUMMARY_FILE = join(DATA_DIR, "ttb-cola.jsonl");
export const DETAIL_FILE = join(DATA_DIR, "ttb-cola-details.jsonl");
export const STATE_FILE = join(DATA_DIR, "ttb-cola-state.json");
const LEGACY_PROGRESS_FILE = join(DATA_DIR, "ttb-cola.progress.json");

const FAILURE_LOG_CAP = 200;
const JOB_LOG_CAP = 50;

let memo: State | null = null;
let writeQueued = false;
let writing: Promise<void> | null = null;

function emptyState(): State {
  return { version: 1, summaries: {}, details: {}, jobs: [], failures: [] };
}

async function readJsonOrEmpty<T>(path: string, fallback: T): Promise<T> {
  if (!existsSync(path)) return fallback;
  try {
    return JSON.parse(await readFile(path, "utf8")) as T;
  } catch {
    return fallback;
  }
}

export async function loadState(): Promise<State> {
  if (memo) return memo;
  await mkdir(DATA_DIR, { recursive: true });
  const s = await readJsonOrEmpty<State>(STATE_FILE, emptyState());
  if (s.version !== 1) Object.assign(s, emptyState());
  // backfill from legacy progress file (one-time migration)
  if (Object.keys(s.summaries).length === 0 && existsSync(LEGACY_PROGRESS_FILE)) {
    const legacy = await readJsonOrEmpty<Record<string, { expected: number; captured: number }>>(
      LEGACY_PROGRESS_FILE,
      {},
    );
    for (const [iso, p] of Object.entries(legacy)) {
      s.summaries[iso] = {
        status: "complete",
        expected: p.expected,
        captured: p.captured,
        attempts: 1,
        completedAt: new Date(0).toISOString(),
      };
    }
  }
  // backfill detail completeness from existing detail JSONL
  if (existsSync(DETAIL_FILE)) {
    const raw = await readFile(DETAIL_FILE, "utf8");
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      try {
        const obj = JSON.parse(line) as { ttb_id?: string; fetched_at?: string };
        if (obj.ttb_id && !s.details[obj.ttb_id]) {
          s.details[obj.ttb_id] = {
            status: "complete",
            attempts: 1,
            completedAt: obj.fetched_at,
          };
        }
      } catch { /* skip malformed */ }
    }
  }
  // any job left as "running" or "queued" from a prior crashed process is stale
  for (const j of s.jobs) {
    if (j.status === "running" || j.status === "queued") {
      j.status = "failed";
      j.error = j.error ?? "process exited before job finished";
      j.finishedAt = j.finishedAt ?? new Date().toISOString();
    }
  }
  memo = s;
  return s;
}

// debounce writes — bursts of mutations during a job collapse into one fsync.
export function scheduleSave(): void {
  if (!memo) return;
  if (writeQueued) return;
  writeQueued = true;
  setTimeout(async () => {
    writeQueued = false;
    await flushState();
  }, 250).unref?.();
}

export async function flushState(): Promise<void> {
  if (!memo) return;
  if (writing) return writing;
  const snapshot = memo;
  writing = (async () => {
    await mkdir(dirname(STATE_FILE), { recursive: true });
    const tmp = `${STATE_FILE}.tmp`;
    await writeFile(tmp, JSON.stringify(snapshot, null, 2), "utf8");
    await rename(tmp, STATE_FILE);
  })().finally(() => {
    writing = null;
  });
  return writing;
}

export async function appendSummary(rows: SummaryRow[]): Promise<void> {
  if (rows.length === 0) return;
  const lines = rows.map((r) => JSON.stringify(r)).join("\n");
  await mkdir(DATA_DIR, { recursive: true });
  const { appendFile } = await import("node:fs/promises");
  await appendFile(SUMMARY_FILE, `${lines}\n`, "utf8");
}

export async function appendDetail(rec: object): Promise<void> {
  await mkdir(DATA_DIR, { recursive: true });
  const { appendFile } = await import("node:fs/promises");
  await appendFile(DETAIL_FILE, `${JSON.stringify(rec)}\n`, "utf8");
}

export async function loadSummaryIds(): Promise<Set<string>> {
  const seen = new Set<string>();
  if (!existsSync(SUMMARY_FILE)) return seen;
  const raw = await readFile(SUMMARY_FILE, "utf8");
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try {
      const obj = JSON.parse(line) as { ttb_id?: string };
      if (obj.ttb_id) seen.add(obj.ttb_id);
    } catch { /* skip */ }
  }
  return seen;
}

// Stream summary rows, optionally filtered by date range.
export async function* iterSummaryRows(
  fromIso?: string,
  toIso?: string,
): AsyncGenerator<SummaryRow> {
  if (!existsSync(SUMMARY_FILE)) return;
  const raw = await readFile(SUMMARY_FILE, "utf8");
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as SummaryRow;
      if (fromIso && r.completed_date < fromIso) continue;
      if (toIso && r.completed_date > toIso) continue;
      yield r;
    } catch { /* skip */ }
  }
}

export function recordFailure(state: State, ev: FailureEvent): void {
  state.failures.unshift(ev);
  if (state.failures.length > FAILURE_LOG_CAP) {
    state.failures.length = FAILURE_LOG_CAP;
  }
}

export function trimJobs(state: State): void {
  // keep all running/queued + last JOB_LOG_CAP terminal
  const live: Job[] = [];
  const done: Job[] = [];
  for (const j of state.jobs) {
    if (j.status === "queued" || j.status === "running") live.push(j);
    else done.push(j);
  }
  done.sort((a, b) => (b.finishedAt ?? "").localeCompare(a.finishedAt ?? ""));
  state.jobs = [...live, ...done.slice(0, JOB_LOG_CAP)];
}

export function setDay(
  state: State,
  iso: string,
  patch: Partial<DayState>,
): void {
  const prev = state.summaries[iso] ?? {
    status: "pending" as const,
    expected: 0,
    captured: 0,
    attempts: 0,
  };
  state.summaries[iso] = { ...prev, ...patch };
  scheduleSave();
}

export function setDetail(
  state: State,
  ttbId: string,
  patch: Partial<DetailState>,
): void {
  const prev = state.details[ttbId] ?? {
    status: "in_progress" as const,
    attempts: 0,
  };
  state.details[ttbId] = { ...prev, ...patch };
  scheduleSave();
}

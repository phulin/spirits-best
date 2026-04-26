/**
 * TTB COLA ingester — long-running HTTP service.
 *
 *   npm run ingest:ttb               # starts on http://localhost:8788
 *   npm run ingest:ttb -- --port=9000
 *
 * Open the URL in a browser for the dashboard, or hit the JSON API:
 *   POST /api/ingest/summaries  {from,to,retryFailed}     queue a date-range scrape
 *   POST /api/ingest/details    {since,limit,retryFailed} queue a detail-page scrape
 *   GET  /api/state                                       full persisted state
 *   GET  /api/coverage                                    coverage + failure summary
 *   GET  /api/jobs                                        recent jobs
 *   POST /api/jobs/:id/cancel                             cancel a running job
 *
 * State lives in data/ttb-cola-state.json; appended row data in
 * data/ttb-cola.jsonl (summaries) and data/ttb-cola-details.jsonl (details).
 */
import { buildSink } from "./ttb/d1.ts";
import { setSink, setStateRef } from "./ttb/jobs.ts";
import { setIngestTargets, startServer } from "./ttb/server.ts";
import { loadState } from "./ttb/state.ts";

function parsePort(): number {
  const arg = process.argv.find((a) => a.startsWith("--port="));
  if (arg) return Number(arg.slice("--port=".length));
  if (process.env.TTB_PORT) return Number(process.env.TTB_PORT);
  return 8788;
}

async function main() {
  const state = await loadState();
  setStateRef(state);
  const { sink, targets, warnings } = await buildSink();
  setSink(sink);
  setIngestTargets({ targets, warnings, description: sink.describe() });
  for (const w of warnings) process.stdout.write(`  warn: ${w}\n`);
  process.stdout.write(`  ingest targets: ${targets.join(", ") || "(none)"} → ${sink.describe()}\n`);
  startServer(parsePort());
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

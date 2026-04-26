import { For, Show, createMemo, createResource, createSignal, onCleanup, onMount } from "solid-js";
import { ingester, type Coverage, type Job, type State } from "../api/ingester";

export function IngestPage() {
  const [state, { refetch: refetchState }] = createResource<State>(ingester.state);
  const [coverage, { refetch: refetchCoverage }] = createResource<Coverage>(ingester.coverage);
  const [error, setError] = createSignal<string | null>(null);

  const refresh = async () => {
    try {
      await Promise.all([refetchState(), refetchCoverage()]);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  // poll every 2s while a job is live, every 8s otherwise
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = () => {
    const live = state()?.jobs.some((j) => j.status === "running" || j.status === "queued") ?? false;
    timer = setTimeout(async () => {
      await refresh();
      tick();
    }, live ? 2000 : 8000);
  };
  onMount(tick);
  onCleanup(() => { if (timer) clearTimeout(timer); });

  const today = new Date().toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);

  const [from, setFrom] = createSignal(monthAgo);
  const [to, setTo] = createSignal(today);
  const [summaryRetry, setSummaryRetry] = createSignal(false);
  const [detailSince, setDetailSince] = createSignal(monthAgo);
  const [detailLimit, setDetailLimit] = createSignal<string>("");
  const [detailRetry, setDetailRetry] = createSignal(false);
  const [busy, setBusy] = createSignal(false);

  const runSummary = async () => {
    setBusy(true);
    try {
      await ingester.enqueueSummary({ from: from(), to: to(), retryFailed: summaryRetry() });
      await refresh();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const runDetail = async () => {
    setBusy(true);
    try {
      const limit = detailLimit().trim() ? Number(detailLimit()) : undefined;
      await ingester.enqueueDetail({ since: detailSince(), limit, retryFailed: detailRetry() });
      await refresh();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };
  const cancel = async (id: string) => {
    try { await ingester.cancel(id); await refresh(); }
    catch (e) { setError((e as Error).message); }
  };
  const retryDay = async (date: string) => {
    if (!confirm(`re-scrape ${date}?`)) return;
    try {
      await ingester.enqueueSummary({ from: date, to: date, retryFailed: true });
      await refresh();
    } catch (e) { setError((e as Error).message); }
  };

  const calendar = createMemo(() => {
    const s = state();
    const days: { iso: string; status: string; expected: number; captured: number; lastError?: string }[] = [];
    const now = new Date();
    for (let i = 89; i >= 0; i--) {
      const iso = new Date(now.getTime() - i * 86400000).toISOString().slice(0, 10);
      const d = s?.summaries[iso];
      if (d) {
        days.push({ iso, status: d.status, expected: d.expected, captured: d.captured, lastError: d.lastError });
      } else {
        days.push({ iso, status: "missing", expected: 0, captured: 0 });
      }
    }
    return days;
  });

  const detailRate = createMemo(() => {
    const c = coverage();
    if (!c) return null;
    const tot = c.details.detailsComplete + c.details.detailsFailed + c.details.detailsPending;
    if (tot === 0) return { complete: 0, failed: 0, pending: 0, total: 0 };
    return {
      complete: c.details.detailsComplete / tot,
      failed: c.details.detailsFailed / tot,
      pending: c.details.detailsPending / tot,
      total: tot,
    };
  });

  const summaryFailRate = createMemo(() => {
    const c = coverage();
    if (!c || c.summary.totalDays === 0) return 0;
    return c.summary.failedDays / c.summary.totalDays;
  });

  const dayClass = (status: string, captured: number, expected: number) => {
    if (status === "complete") return captured >= expected ? "cal__day cal__day--ok" : "cal__day cal__day--partial";
    if (status === "failed") return "cal__day cal__day--fail";
    if (status === "in_progress") return "cal__day cal__day--running";
    return "cal__day cal__day--missing";
  };

  return (
    <div class="page ingest">
      <header class="ingest__hd">
        <h1>TTB COLA ingester</h1>
        <div class="muted">
          public registry · 10 req/s · state at <code>data/ttb-cola-state.json</code>
        </div>
        <Show when={coverage()?.targets}>
          <div class="ingest__targets">
            <span class="muted">writes to:</span>
            <For each={coverage()!.targets!.targets}>{(t) => <span class="pill pill--target">{t}</span>}</For>
            <span class="muted">→ <code>{coverage()!.targets!.description}</code></span>
            <For each={coverage()!.targets!.warnings}>{(w) => <span class="ingest__warn">⚠ {w}</span>}</For>
          </div>
        </Show>
      </header>

      <Show when={error()}>
        <div class="ingest__err">
          ingester unreachable: <code>{error()}</code>
          <div class="muted">start it with <code>npm run ingest:ttb</code></div>
        </div>
      </Show>

      <section class="ingest__stats">
        <Stat label="summary days" value={coverage()?.summary.completeDays ?? "—"}
              sub={coverage() ? `${coverage()!.summary.rangeFrom ?? "—"} → ${coverage()!.summary.rangeTo ?? "—"}` : ""} />
        <Stat label="rows captured" value={coverage()?.summary.totalCaptured.toLocaleString() ?? "—"}
              sub={coverage() ? `${coverage()!.summary.failedDays} day(s) failed (${(summaryFailRate() * 100).toFixed(1)}%)` : ""} />
        <Stat label="detail records" value={coverage()?.details.detailsComplete.toLocaleString() ?? "—"}
              sub={coverage() ? `${coverage()!.details.detailsPending.toLocaleString()} pending · ${coverage()!.details.detailsFailed.toLocaleString()} failed` : ""} />
        <Stat label="active jobs" value={state()?.jobs.filter((j) => j.status === "running" || j.status === "queued").length ?? "—"}
              sub={`${state()?.jobs.length ?? 0} in log · ${state()?.failures.length ?? 0} failure events`} />
      </section>

      <Show when={detailRate() && detailRate()!.total > 0}>
        <section class="ingest__bar">
          <h2>detail coverage</h2>
          <div class="bar">
            <div class="bar__seg bar__seg--ok" style={{ width: `${detailRate()!.complete * 100}%` }} title={`complete ${(detailRate()!.complete * 100).toFixed(1)}%`} />
            <div class="bar__seg bar__seg--fail" style={{ width: `${detailRate()!.failed * 100}%` }} title={`failed ${(detailRate()!.failed * 100).toFixed(1)}%`} />
            <div class="bar__seg bar__seg--pending" style={{ width: `${detailRate()!.pending * 100}%` }} title={`pending ${(detailRate()!.pending * 100).toFixed(1)}%`} />
          </div>
          <div class="muted ingest__bar-key">
            <span class="dot dot--ok"/> complete <span class="dot dot--fail"/> failed <span class="dot dot--pending"/> pending
          </div>
        </section>
      </Show>

      <section>
        <h2>summary coverage <span class="muted">(last 90 days · click a day to retry)</span></h2>
        <div class="cal">
          <For each={calendar()}>{(d) => (
            <button
              class={dayClass(d.status, d.captured, d.expected)}
              title={`${d.iso} — ${d.status} (${d.captured}/${d.expected})${d.lastError ? "\n" + d.lastError : ""}`}
              onClick={() => retryDay(d.iso)}
              type="button"
            />
          )}</For>
        </div>
        <div class="muted ingest__cal-key">
          <span class="dot dot--ok"/> complete
          <span class="dot dot--partial"/> partial
          <span class="dot dot--running"/> in progress
          <span class="dot dot--fail"/> failed
          <span class="dot dot--missing"/> not attempted
        </div>
      </section>

      <section class="ingest__forms">
        <div class="ingest__card">
          <h3>queue summary scrape</h3>
          <label>from <input type="date" value={from()} onInput={(e) => setFrom(e.currentTarget.value)} /></label>
          <label>to <input type="date" value={to()} onInput={(e) => setTo(e.currentTarget.value)} /></label>
          <label class="ingest__check"><input type="checkbox" checked={summaryRetry()} onChange={(e) => setSummaryRetry(e.currentTarget.checked)} /> re-run already complete</label>
          <button type="button" class="btn" disabled={busy()} onClick={runSummary}>queue</button>
        </div>
        <div class="ingest__card">
          <h3>queue detail scrape</h3>
          <label>since <input type="date" value={detailSince()} onInput={(e) => setDetailSince(e.currentTarget.value)} /></label>
          <label>limit <input type="number" placeholder="(none)" value={detailLimit()} onInput={(e) => setDetailLimit(e.currentTarget.value)} /></label>
          <label class="ingest__check"><input type="checkbox" checked={detailRetry()} onChange={(e) => setDetailRetry(e.currentTarget.checked)} /> retry failed</label>
          <button type="button" class="btn" disabled={busy()} onClick={runDetail}>queue</button>
        </div>
      </section>

      <section>
        <h2>jobs</h2>
        <Show when={(state()?.jobs.length ?? 0) > 0} fallback={<div class="muted">no jobs yet.</div>}>
          <table class="ingest__tbl">
            <thead>
              <tr><th>kind</th><th>status</th><th>params</th><th>progress</th><th>message</th><th>started</th><th /></tr>
            </thead>
            <tbody>
              <For each={state()?.jobs.slice(0, 12)}>{(j: Job) => (
                <tr>
                  <td>{j.kind}</td>
                  <td><span class={`pill pill--${j.status}`}>{j.status}</span></td>
                  <td><code class="ingest__code">{JSON.stringify(j.params)}</code></td>
                  <td>{j.progress.processed}/{j.progress.total} <span class="muted">(+{j.progress.added})</span></td>
                  <td>{j.message}</td>
                  <td class="muted ingest__ts">{j.startedAt ?? j.enqueuedAt}</td>
                  <td>
                    <Show when={j.status === "running" || j.status === "queued"}>
                      <button type="button" class="btn btn--ghost" onClick={() => cancel(j.id)}>cancel</button>
                    </Show>
                  </td>
                </tr>
              )}</For>
            </tbody>
          </table>
        </Show>
      </section>

      <section>
        <h2>failure summary <span class="muted">(grouped by error message)</span></h2>
        <Show when={(coverage()?.failures.length ?? 0) > 0} fallback={<div class="muted">no failures recorded.</div>}>
          <table class="ingest__tbl">
            <thead><tr><th>kind</th><th>count</th><th>last seen</th><th>message</th></tr></thead>
            <tbody>
              <For each={coverage()?.failures.slice(0, 20)}>{(f) => (
                <tr>
                  <td>{f.kind}</td>
                  <td class="ingest__num">{f.count}</td>
                  <td class="muted ingest__ts">{f.lastAt}</td>
                  <td><code class="ingest__code">{f.message}</code></td>
                </tr>
              )}</For>
            </tbody>
          </table>
        </Show>
      </section>
    </div>
  );
}

function Stat(props: { label: string; value: string | number; sub: string }) {
  return (
    <div class="ingest__stat">
      <div class="ingest__stat-label">{props.label}</div>
      <div class="ingest__stat-value">{props.value}</div>
      <div class="ingest__stat-sub muted">{props.sub}</div>
    </div>
  );
}

import type { State } from "./types.ts";

export function renderDashboard(
  state: State,
  coverage: ReturnType<typeof import("./server.ts").buildCoverage>,
): string {
  const css = `
    body { font-family: -apple-system, system-ui, sans-serif; margin: 0; padding: 24px; background: #0e1116; color: #e6edf3; }
    h1, h2 { margin: 0 0 8px; font-weight: 600; }
    h1 { font-size: 22px; }
    h2 { font-size: 16px; margin-top: 24px; color: #8b949e; }
    .grid { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
    .card { background: #161b22; border: 1px solid #30363d; border-radius: 8px; padding: 16px; }
    .stat { font-size: 28px; font-weight: 600; }
    .sub { color: #8b949e; font-size: 12px; }
    .calendar { display: grid; grid-template-columns: repeat(auto-fill, 18px); gap: 3px; margin-top: 8px; }
    .day { width: 18px; height: 18px; border-radius: 3px; cursor: pointer; }
    .day.complete { background: #2ea043; }
    .day.partial { background: #d29922; }
    .day.failed { background: #f85149; }
    .day.in_progress { background: #58a6ff; }
    .day.missing { background: #21262d; }
    .day:hover { outline: 1px solid #e6edf3; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid #30363d; }
    th { color: #8b949e; font-weight: 500; }
    button { background: #238636; color: #fff; border: 0; border-radius: 6px; padding: 6px 12px; cursor: pointer; font-size: 13px; }
    button.secondary { background: #30363d; }
    button.danger { background: #da3633; }
    input { background: #0d1117; color: #e6edf3; border: 1px solid #30363d; border-radius: 6px; padding: 6px 8px; font-size: 13px; }
    .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    pre { background: #0d1117; padding: 8px; border-radius: 6px; overflow-x: auto; font-size: 12px; }
    .pill { display: inline-block; padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: 500; }
    .pill.queued { background: #1f6feb; }
    .pill.running { background: #d29922; color: #000; }
    .pill.done { background: #238636; }
    .pill.failed { background: #da3633; }
    .pill.cancelled { background: #6e7681; }
  `;

  const def = (() => {
    const today = new Date();
    const to = today.toISOString().slice(0, 10);
    const from = new Date(today.getTime() - 30 * 86400000).toISOString().slice(0, 10);
    return { from, to };
  })();

  const dayCells = renderCalendar(state, 90);

  const recentJobs = state.jobs.slice(0, 8);
  const failures = coverage.failures.slice(0, 12);

  const html = `<!doctype html>
<html><head><meta charset="utf-8"><title>TTB COLA ingester</title><style>${css}</style></head>
<body>
  <h1>TTB COLA ingester</h1>
  <div class="sub">data source: ttbonline.gov public registry · rate limit: 10 req/s</div>

  <div class="grid" style="margin-top:16px">
    <div class="card">
      <div class="sub">summary days complete</div>
      <div class="stat">${coverage.summary.completeDays}</div>
      <div class="sub">range: ${coverage.summary.rangeFrom ?? "—"} → ${coverage.summary.rangeTo ?? "—"}</div>
    </div>
    <div class="card">
      <div class="sub">summary rows captured</div>
      <div class="stat">${coverage.summary.totalCaptured.toLocaleString()}</div>
      <div class="sub">${coverage.summary.failedDays} day(s) failed</div>
    </div>
    <div class="card">
      <div class="sub">detail records</div>
      <div class="stat">${coverage.details.detailsComplete.toLocaleString()}</div>
      <div class="sub">pending ${coverage.details.detailsPending.toLocaleString()} · failed ${coverage.details.detailsFailed.toLocaleString()}</div>
    </div>
    <div class="card">
      <div class="sub">recent failures</div>
      <div class="stat">${state.failures.length}</div>
      <div class="sub">${coverage.failures.length} unique error message(s)</div>
    </div>
  </div>

  <h2>summary coverage (last 90 days)</h2>
  <div class="sub">green = complete · amber = partial · blue = in progress · red = failed · grey = not attempted. Click a day to retry it.</div>
  <div class="calendar" id="calendar">${dayCells}</div>

  <h2>actions</h2>
  <div class="card">
    <div class="row" style="margin-bottom:8px">
      <strong>summary scrape:</strong>
      from <input id="from" type="date" value="${def.from}">
      to <input id="to" type="date" value="${def.to}">
      <label><input id="retryFailed" type="checkbox"> retry failed</label>
      <button onclick="ingestSummaries()">run</button>
    </div>
    <div class="row">
      <strong>detail scrape:</strong>
      since <input id="since" type="date" value="${def.from}">
      limit <input id="limit" type="number" placeholder="(none)" style="width:90px">
      <label><input id="retryFailedDetail" type="checkbox"> retry failed</label>
      <button onclick="ingestDetails()">run</button>
    </div>
  </div>

  <h2>jobs</h2>
  <table>
    <thead><tr><th>kind</th><th>status</th><th>params</th><th>progress</th><th>message</th><th>started</th><th></th></tr></thead>
    <tbody>
      ${recentJobs.map((j) => `<tr>
        <td>${j.kind}</td>
        <td><span class="pill ${j.status}">${j.status}</span></td>
        <td><code>${escapeHtml(JSON.stringify(j.params))}</code></td>
        <td>${j.progress.processed}/${j.progress.total} (+${j.progress.added})</td>
        <td>${escapeHtml(j.message)}</td>
        <td class="sub">${j.startedAt ?? j.enqueuedAt}</td>
        <td>${
          j.status === "running" || j.status === "queued"
            ? `<button class="danger" onclick="cancelJob('${j.id}')">cancel</button>`
            : ""
        }</td>
      </tr>`).join("")}
    </tbody>
  </table>

  <h2>failure summary</h2>
  ${failures.length === 0 ? "<div class=sub>no failures recorded.</div>" : `<table>
    <thead><tr><th>kind</th><th>count</th><th>last seen</th><th>message</th></tr></thead>
    <tbody>
      ${failures.map((f) => `<tr>
        <td>${f.kind}</td>
        <td>${f.count}</td>
        <td class="sub">${f.lastAt}</td>
        <td><code>${escapeHtml(f.message)}</code></td>
      </tr>`).join("")}
    </tbody>
  </table>`}

  <script>
    async function post(path, body) {
      const r = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      return r.json();
    }
    async function ingestSummaries() {
      await post("/api/ingest/summaries", {
        from: document.getElementById("from").value,
        to: document.getElementById("to").value,
        retryFailed: document.getElementById("retryFailed").checked,
      });
      setTimeout(() => location.reload(), 300);
    }
    async function ingestDetails() {
      const limit = document.getElementById("limit").value;
      await post("/api/ingest/details", {
        since: document.getElementById("since").value,
        limit: limit ? Number(limit) : undefined,
        retryFailed: document.getElementById("retryFailedDetail").checked,
      });
      setTimeout(() => location.reload(), 300);
    }
    async function cancelJob(id) {
      await post("/api/jobs/" + id + "/cancel", {});
      setTimeout(() => location.reload(), 300);
    }
    document.querySelectorAll("#calendar .day[data-date]").forEach((el) => {
      el.addEventListener("click", async () => {
        const d = el.getAttribute("data-date");
        if (!confirm("re-scrape " + d + "?")) return;
        await post("/api/ingest/summaries", { from: d, to: d, retryFailed: true });
        setTimeout(() => location.reload(), 300);
      });
    });
    // poll for live updates while a job is running
    const live = ${JSON.stringify(state.jobs.some((j) => j.status === "running" || j.status === "queued"))};
    if (live) setTimeout(() => location.reload(), 2500);
  </script>
</body></html>`;
  return html;
}

function renderCalendar(state: State, days: number): string {
  const today = new Date();
  const cells: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today.getTime() - i * 86400000);
    const iso = d.toISOString().slice(0, 10);
    const s = state.summaries[iso];
    let cls = "missing";
    let title = `${iso} — not attempted`;
    if (s) {
      if (s.status === "complete") {
        cls = s.captured >= s.expected ? "complete" : "partial";
        title = `${iso} — ${s.captured}/${s.expected} captured`;
      } else if (s.status === "failed") {
        cls = "failed";
        title = `${iso} — failed: ${s.lastError ?? "unknown"}`;
      } else if (s.status === "in_progress") {
        cls = "in_progress";
        title = `${iso} — in progress (${s.captured}/${s.expected})`;
      }
    }
    cells.push(`<div class="day ${cls}" data-date="${iso}" title="${escapeHtml(title)}"></div>`);
  }
  return cells.join("");
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

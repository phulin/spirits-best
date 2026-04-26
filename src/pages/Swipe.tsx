import { createResource, Show } from "solid-js";

type Health = { ok: boolean; ts: string };

async function fetchHealth(): Promise<Health> {
  const res = await fetch("/api/health");
  if (!res.ok) throw new Error(`health ${res.status}`);
  return res.json();
}

export function SwipePage() {
  const [health] = createResource(fetchHealth);

  return (
    <section class="page">
      <h1>Swipe</h1>
      <p class="muted">Pair UI lands in Phase 2. API connection check below.</p>
      <Show when={health()} fallback={<p>checking api…</p>}>
        {(h) => (
          <pre class="health">{JSON.stringify(h(), null, 2)}</pre>
        )}
      </Show>
    </section>
  );
}

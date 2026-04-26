import { createResource, For, Show } from "solid-js";
import { fetchLeaderboard } from "../api";

export function LeaderboardPage() {
  const [data] = createResource(() => fetchLeaderboard());

  return (
    <section class="page">
      <h1>Leaderboard</h1>
      <Show when={data.loading}>
        <p class="muted">loading…</p>
      </Show>
      <Show when={data.error}>
        <p class="error">error: {(data.error as Error).message}</p>
      </Show>
      <Show when={data()?.rows.length === 0}>
        <p class="muted">No rated spirits yet — swipe more.</p>
      </Show>
      <Show when={data()} keyed>
        {(d) => (
          <Show when={d.rows.length > 0}>
            <ol class="lb">
              <For each={d.rows}>
                {(r, i) => (
                  <li class="lb__row">
                    <span class="lb__rank">{i() + 1}</span>
                    <div class="lb__main">
                      <div class="lb__name">{r.name}</div>
                      <div class="lb__sub">
                        <Show when={r.brand}>{r.brand} · </Show>
                        <Show when={r.category}>{r.category} · </Show>
                        {r.nBattles} battles
                      </div>
                    </div>
                    <span class="lb__elo">{Math.round(r.elo)}</span>
                  </li>
                )}
              </For>
            </ol>
          </Show>
        )}
      </Show>
    </section>
  );
}

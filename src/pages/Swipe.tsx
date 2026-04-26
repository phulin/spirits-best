import { createSignal, Show, onMount } from "solid-js";
import { fetchPair, postBattle, type Pair } from "../api";
import { SpiritCard } from "../components/SpiritCard";

type Status = "loading" | "ready" | "deciding" | "error" | "empty";

export function SwipePage() {
  const [pair, setPair] = createSignal<Pair | null>(null);
  const [status, setStatus] = createSignal<Status>("loading");
  const [error, setError] = createSignal<string | null>(null);

  async function load() {
    setStatus("loading");
    setError(null);
    try {
      const p = await fetchPair();
      setPair(p);
      setStatus("ready");
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.includes("404")) {
        setStatus("empty");
      } else {
        setError(msg);
        setStatus("error");
      }
    }
  }

  async function decide(winner: "left" | "right" | "skip") {
    const p = pair();
    if (!p || status() !== "ready") return;
    setStatus("deciding");
    try {
      await postBattle(p.battleId, winner);
    } catch (e) {
      setError((e as Error).message);
    }
    await load();
  }

  onMount(load);

  return (
    <section class="page page--swipe">
      <h1 class="visually-hidden">Swipe</h1>

      <Show when={status() === "loading"}>
        <p class="muted">loading…</p>
      </Show>

      <Show when={status() === "empty"}>
        <p class="muted">No spirits loaded yet. Run the ingest script.</p>
      </Show>

      <Show when={status() === "error"}>
        <p class="error">error: {error()}</p>
        <button type="button" class="btn" onClick={load}>retry</button>
      </Show>

      <Show when={(status() === "ready" || status() === "deciding") && pair()}>
        {(p) => (
          <div class="swipe">
            <div class="swipe__pair">
              <button
                type="button"
                class="swipe__pick"
                disabled={status() === "deciding"}
                onClick={() => decide("left")}
                aria-label={`Choose ${p().left.name}`}
              >
                <SpiritCard card={p().left} />
              </button>
              <div class="swipe__vs">vs</div>
              <button
                type="button"
                class="swipe__pick"
                disabled={status() === "deciding"}
                onClick={() => decide("right")}
                aria-label={`Choose ${p().right.name}`}
              >
                <SpiritCard card={p().right} />
              </button>
            </div>
            <div class="swipe__actions">
              <button
                type="button"
                class="btn btn--ghost"
                disabled={status() === "deciding"}
                onClick={() => decide("skip")}
              >
                skip
              </button>
            </div>
          </div>
        )}
      </Show>
    </section>
  );
}

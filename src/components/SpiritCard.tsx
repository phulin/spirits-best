import type { SpiritCard as TCard } from "../api";
import { Show } from "solid-js";

export function SpiritCard(props: { card: TCard }) {
  return (
    <article class="card">
      <Show when={props.card.image_url} fallback={<div class="card__image card__image--empty" />}>
        {(src) => <img class="card__image" src={src()} alt="" loading="lazy" />}
      </Show>
      <div class="card__body">
        <div class="card__name">{props.card.name}</div>
        <Show when={props.card.brand}>
          <div class="card__brand">{props.card.brand}</div>
        </Show>
        <div class="card__meta">
          <Show when={props.card.category}>
            {(c) => <span class="chip">{c()}</span>}
          </Show>
          <Show when={props.card.abv != null}>
            <span class="chip">{props.card.abv?.toFixed(0)}%</span>
          </Show>
          <Show when={props.card.country}>
            {(c) => <span class="chip chip--muted">{c()}</span>}
          </Show>
        </div>
      </div>
    </article>
  );
}

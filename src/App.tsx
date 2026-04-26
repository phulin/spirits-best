import type { ParentComponent } from "solid-js";
import { A } from "@solidjs/router";

export const App: ParentComponent = (props) => {
  return (
    <div class="app">
      <main class="app__main">{props.children}</main>
      <nav class="app__nav">
        <A href="/" class="app__nav-link" end>Swipe</A>
        <A href="/leaderboard" class="app__nav-link">Leaderboard</A>
        <A href="/ingest" class="app__nav-link">Ingest</A>
      </nav>
    </div>
  );
};

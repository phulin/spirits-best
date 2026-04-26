/* @refresh reload */
import { render } from "solid-js/web";
import { Router, Route } from "@solidjs/router";
import { App } from "./App";
import { SwipePage } from "./pages/Swipe";
import { LeaderboardPage } from "./pages/Leaderboard";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("#root not found");

render(
  () => (
    <Router root={App}>
      <Route path="/" component={SwipePage} />
      <Route path="/leaderboard" component={LeaderboardPage} />
    </Router>
  ),
  root,
);

export type SpiritCard = {
  id: string;
  name: string;
  brand: string | null;
  category: string | null;
  abv: number | null;
  country: string | null;
  image_url: string | null;
};

export type Pair = {
  battleId: string;
  left: SpiritCard;
  right: SpiritCard;
};

export type LeaderboardRow = {
  id: string;
  name: string;
  brand: string | null;
  category: string | null;
  abv: number | null;
  country: string | null;
  imageUrl: string | null;
  elo: number;
  nBattles: number;
};

export async function fetchPair(): Promise<Pair> {
  const res = await fetch("/api/pair", { credentials: "include" });
  if (!res.ok) throw new Error(`pair ${res.status}`);
  return res.json();
}

export async function postBattle(
  battleId: string,
  winner: "left" | "right" | "skip",
): Promise<void> {
  const res = await fetch(`/api/battles/${battleId}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ winner }),
  });
  if (!res.ok) throw new Error(`battle ${res.status}`);
}

export async function fetchLeaderboard(category?: string): Promise<{ rows: LeaderboardRow[] }> {
  const url = new URL("/api/leaderboard", location.origin);
  if (category) url.searchParams.set("category", category);
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`leaderboard ${res.status}`);
  return res.json();
}

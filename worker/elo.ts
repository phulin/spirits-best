export const DEFAULT_ELO = 1500;
export const DEFAULT_K = 24;

export function expectedScore(ra: number, rb: number): number {
  return 1 / (1 + 10 ** ((rb - ra) / 400));
}

export function updateElo(
  ra: number,
  rb: number,
  outcome: "left" | "right",
  k: number = DEFAULT_K,
): { left: number; right: number } {
  const ea = expectedScore(ra, rb);
  const eb = 1 - ea;
  const sa = outcome === "left" ? 1 : 0;
  const sb = 1 - sa;
  return {
    left: ra + k * (sa - ea),
    right: rb + k * (sb - eb),
  };
}

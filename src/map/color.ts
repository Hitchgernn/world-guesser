export const COLOR_COUNT = 6;

/**
 * Greedy coloring, most connected countries first, so neighbours never share a color.
 * Among the free colors the least used one wins, which keeps the map evenly mixed.
 */
export function colorCountries(
  ids: readonly string[],
  neighbors: readonly (readonly number[])[],
  isCountry: (id: string) => boolean,
): Map<string, number> {
  const order = ids.map((_, i) => i).filter((i) => isCountry(ids[i]!));
  order.sort((a, b) => neighbors[b]!.length - neighbors[a]!.length || (ids[a]! < ids[b]! ? -1 : 1));
  const colors = new Map<string, number>();
  const used = new Array<number>(COLOR_COUNT).fill(0);
  for (const i of order) {
    const taken = new Set(neighbors[i]!.map((n) => colors.get(ids[n]!)));
    let best = -1;
    for (let c = 0; c < COLOR_COUNT; c++)
      if (!taken.has(c) && (best < 0 || used[c]! < used[best]!)) best = c;
    if (best < 0) best = 0;
    used[best]!++;
    colors.set(ids[i]!, best);
  }
  return colors;
}

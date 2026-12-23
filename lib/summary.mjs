export function orderSummary(runs, short = false) {
  const levels = new Map();
  for (const { title, options, dungeon } of runs) {
    const level = title.replace(/^Mythic\+ \+/, "Mythic +");
    if (!levels.has(level))
      levels.set(level, { total: 0, variants: new Map() });
    const group = levels.get(level);
    group.total++;
    if (!group.variants.has(options))
      group.variants.set(options, { total: 0, keys: new Map() });
    const spec = group.variants.get(options);
    spec.total++;
    if (dungeon && dungeon !== "Standard")
      spec.keys.set(dungeon, (spec.keys.get(dungeon) || 0) + 1);
  }
  return Array.from(levels, ([level, { total, variants }]) => {
    const heading = total + " × " + level;
    if (short) return heading;
    const details = Array.from(variants, ([options, { total, keys }]) => {
      const names = Array.from(keys)
        .sort(([a], [b]) => Number(a === "Random") - Number(b === "Random"))
        .map(([name, n]) => n + " × " + name);
      return [
        variants.size > 1 ? total + " runs" : "",
        options,
        names.join(", "),
      ]
        .filter(Boolean)
        .join(" · ");
    }).filter(Boolean);
    return [heading, details.join(" / ")].filter(Boolean).join(" · ");
  }).join(" | ");
}

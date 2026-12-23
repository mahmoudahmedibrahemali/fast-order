export function ensure(ok, message = "Invalid request") {
  if (!ok) throw new Error(message);
}
export function str(x, max = 100) {
  ensure(
    typeof x === "string" && x.trim().length && x.trim().length <= max,
    "Check required fields and length",
  );
  return x.trim();
}
export function integer(x, min = 0, max = 10000000) {
  ensure(
    Number.isSafeInteger(x) && x >= min && x <= max,
    "Invalid amount or quantity",
  );
  return x;
}
const dungeons = [
  "Random",
  "Altar of Fangs",
  "Murder Row",
  "Den of Nalorakk",
  "The Blinding Vale",
  "Voidscar Arena",
  "Ruby Life Pools",
  "Kings\' Rest",
  "Temple of Sethraliss",
];
export function quote(groups, services, rules, region, coupon = 0) {
  ensure(
    ["US", "EU"].includes(region) &&
      Array.isArray(groups) &&
      groups.length &&
      groups.length <= 99,
  );
  const runs = [],
    items = [];
  let subtotal = 0,
    pay = 0,
    keys = 0,
    keyTotal = 0;
  for (const g of groups) {
    const s = services.find(
      (s) =>
        s.active &&
        (g.service
          ? s.id === g.service && !s.level
          : s.level && String(s.level) === g.level),
    );
    ensure(s, "Service unavailable");
    let percent = 100 + (region === "US" ? rules.us : 0);
    let counts = [["Standard", integer(g.quantity, 1, 99)]],
      options = "";
    if (s.level) {
      ensure(
        ["Timer", "Out of Timer"].includes(g.run) &&
          ["No Loot", "1", "2", "3", "4"].includes(g.trader),
      );
      ensure(
        ["Random", "Specific Dungeons"].includes(g.dungeon) &&
          Array.isArray(g.counts) &&
          g.counts.length <= 9 &&
          g.counts.length,
      );
      counts = g.counts;
      ensure(
        counts.every(
          ([n]) =>
            dungeons.includes(n) && (g.dungeon !== "Random" || n === "Random"),
        ),
      );
      ensure(
        counts.reduce((a, [, n]) => a + integer(n, 1, 99), 0) === g.quantity,
      );
      percent +=
        (g.run === "Timer" ? rules.timer : 0) +
        (g.trader === "3" ? rules.loot3 : g.trader === "4" ? rules.loot4 : 0) +
        (counts.some(([name]) => name !== "Random") ? rules.named : 0);
      options =
        g.run +
        " · " +
        (g.trader === "No Loot" ? g.trader : g.trader + " traders");
      keys += g.quantity;
    }
    const unit = Math.round((s.sale * percent) / 100);
    if (s.level) keyTotal += unit * g.quantity;
    subtotal += unit * g.quantity;
    pay += s.pay * g.quantity;
    items.push({ title: s.title, unit, quantity: g.quantity });
    for (const [name, n] of counts)
      for (let i = 0; i < n; i++) {
        ensure(runs.length < 99, "Maximum 99 runs per order");
        runs.push({
          title: s.title,
          options,
          dungeon: name,
          timed: g.run === "Timer" && !!s.level,
          status: "Waiting",
        });
      }
  }
  const total = Math.round(
    ((subtotal -
      (keys >= rules.minimum
        ? keyTotal - Math.round((keyTotal * (100 - rules.discount)) / 100)
        : 0)) *
      (100 - coupon)) /
      100,
  );
  ensure(
    total > 0 && total <= 100000000 && pay <= total,
    "Price needs owner review",
  );
  return { runs, items, total, subtotal, pay, region, groups };
}

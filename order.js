async function configureStore() {
  const { services, rules, customer } = await fetch(
    "/api/shop?action=catalog",
  ).then((r) => r.json());
  const embedded =
    window.parent !== window &&
    new URLSearchParams(location.search).has("embedded");
  if (customer && !embedded) {
    location.replace("/dashboard");
    return;
  }
  if (embedded) {
    document.body.classList.add("embedded");
    document
      .querySelectorAll('a[href^="policies.html"]')
      .forEach((link) => (link.target = "_blank"));
  }
  const form = document.querySelector("#configure");
  const place = document.querySelector("#place");
  const review = document.querySelector("#review");
  const keyPrice = document.querySelector("#key-price");
  const price = document.querySelector("#price");
  const emptyOrder = document.querySelector("#cart-empty");
  document
    .querySelector("#discount-progress")
    .setAttribute("aria-label", "Keys toward " + rules.discount + "% off");
  document.querySelector("[name=run][value=Timer]+span small").textContent =
    "+" + rules.timer + "%";
  document.querySelector(
    '[name=dungeon][value="Specific Dungeons"]+span small',
  ).textContent = "+" + rules.named + "%";
  const usd = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  const keyRates = services.filter((s) => s.level).map((s) => s.sale / 100);
  const money = (cents) => usd.format(cents / 100);
  const offer = document.querySelector("#offer");
  const threshold = rules.minimum;
  const packs = document.querySelectorAll("[data-keys]");
  const progress = document.querySelector("#discount-progress");
  const saveStatus = document.querySelector("#save-status");
  const cartKey = "fast-order.mythic.cart.v1";

  const traderPercent = { 3: rules.loot3, 4: rules.loot4 };

  function addChoices(container, name, values, selected, prefix = "") {
    for (const value of values) {
      const label = document.createElement("label");
      const input = document.createElement("input");
      const caption = document.createElement("span");
      input.type = "radio";
      input.name = name;
      input.value = value;
      input.defaultChecked = value === selected;
      caption.textContent = prefix + value;
      if (name === "trader" && traderPercent[value]) {
        const fee = document.createElement("small");
        fee.textContent = "+" + traderPercent[value] + "%";
        caption.append(" ", fee);
      }
      label.append(input, caption);
      container.append(label);
    }
  }

  const orderLines = document.querySelector("#order-lines");
  const quantityOutput = document.querySelector("#quantity");
  const runPrice = document.querySelector("#run-price");
  const status = document.querySelector("#cart-status");
  const less = document.querySelector("#less");
  const more = document.querySelector("#more");
  const addRun = document.querySelector("#add-run");
  const cart = new Set();

  const maxQuantity = 99;
  let quantity = 1;
  let editing = null;
  const cancelEdit = document.querySelector("#cancel-edit");

  const specificDungeons = [
    "Altar of Fangs",
    "Murder Row",
    "Den of Nalorakk",
    "The Blinding Vale",
    "Voidscar Arena",
    "Ruby Life Pools",
    "Kings' Rest",
    "Temple of Sethraliss",
  ];
  const dungeonPicker = document.querySelector("#dungeon-picker");
  const dungeonGrid = document.querySelector("#dungeon-grid");
  const dungeonProgress = document.querySelector("#dungeon-progress");
  const draftFeedback = document.querySelector("#draft-feedback");
  const dungeonCounts = new Map();

  // Store prices in cents. Each percentage uses the original key rate.
  function runRate(choices, counts = dungeonCounts) {
    const base = keyRates[Number(choices.level) - 7];
    const lootPercent = traderPercent[choices.trader] ?? 0;
    const hasNamedDungeon =
      choices.dungeon === "Specific Dungeons" &&
      [...counts.keys()].some((name) => name !== "Random");
    return Math.round(
      base *
        (100 +
          (choices.run === "Timer" ? rules.timer : 0) +
          lootPercent +
          (hasNamedDungeon ? rules.named : 0)),
    );
  }

  function currentRuns(choices, specific) {
    if (!specific)
      return [{ ...choices, quantity, unitPrice: runRate(choices) }];
    // Include unassigned runs in validation and checkout without changing the picker.
    const counts = new Map(dungeonCounts);
    const remaining = quantity - assignedQuantity();
    if (remaining > 0)
      counts.set("Random", (counts.get("Random") ?? 0) + remaining);
    return [...counts].map(([dungeon, count]) => ({
      ...choices,
      dungeon,
      quantity: count,
      unitPrice: runRate(choices),
    }));
  }

  function assignedQuantity() {
    return [...dungeonCounts.values()].reduce((sum, count) => sum + count, 0);
  }

  function createDungeonRow(name, index) {
    const row = document.createElement("div");
    const label = document.createElement("span");
    const stepper = document.createElement("div");
    const decrease = document.createElement("button");
    const increase = document.createElement("button");
    const count = document.createElement("output");

    row.className = "dungeon-row";
    label.textContent = name;
    stepper.className = "quantity";
    decrease.type = increase.type = "button";
    decrease.textContent = "−";
    increase.textContent = "+";
    decrease.setAttribute("aria-label", "Remove one " + name + " run");
    increase.setAttribute("aria-label", "Add one " + name + " run");
    count.setAttribute("aria-label", name + " run count");
    decrease.addEventListener("click", () => changeDungeonCount(name, -1));
    increase.addEventListener("click", () => changeDungeonCount(name, 1));
    stepper.append(decrease, count, increase);
    const art = document.createElement("i");
    art.className = "dungeon-art";
    art.setAttribute("aria-hidden", "true");
    art.style.backgroundPosition =
      (index % 3) * 50 + "% " + Math.floor(index / 3) * 50 + "%";
    row.append(art, label, stepper);
    dungeonGrid.append(row);
    return { name, decrease, increase, count };
  }

  function fillRandom() {
    const remaining = quantity - assignedQuantity();
    if (remaining > 0) changeDungeonCount("Random", remaining);
  }

  function changeDungeonCount(name, delta) {
    const count = (dungeonCounts.get(name) ?? 0) + delta;
    if (count < 0 || (delta > 0 && assignedQuantity() >= quantity)) return;
    if (count === 0) dungeonCounts.delete(name);
    else dungeonCounts.set(name, count);
    updateSummary();
  }

  function runOptions(run) {
    const loot =
      run.trader === "No Loot"
        ? run.trader
        : run.trader + " loot trader" + (run.trader === "1" ? "" : "s");
    const dungeons = run.runs.map(
      (item) =>
        item.dungeon + (run.runs.length > 1 ? " × " + item.quantity : ""),
    );
    return [run.run, loot, ...dungeons].join(" · ");
  }

  function orderTotal(runs) {
    return runs.reduce((total, run) => total + run.unitPrice * run.quantity, 0);
  }

  function discountedTotal(subtotal, count) {
    return count >= threshold
      ? Math.round((subtotal * (100 - rules.discount)) / 100)
      : subtotal;
  }

  function cartTotals() {
    const runs = [...cart.values()];
    const count = runs.reduce((sum, run) => sum + run.quantity, 0);
    const subtotal = runs.reduce((sum, group) => sum + group.subtotal, 0);
    const total = discountedTotal(subtotal, count);
    return { count, subtotal, total, discount: subtotal - total };
  }

  function celebrate() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const colors = ["#ffce54", "#75ecce", "#529aff", "#e598ff", "#ff728f"];
    for (let i = 0; i < 72; i++) {
      const paper = document.createElement("i");
      paper.className = "confetti";
      paper.style.left = Math.random() * 98 + "vw";
      paper.style.background = colors[i % colors.length];
      document.body.append(paper);
      const fall = paper.animate(
        [
          { transform: "translate(0,0) rotate(0)" },
          {
            transform:
              "translate(" +
              (Math.random() * 240 - 120) +
              "px,105vh) rotate(830deg) rotateX(720deg)",
          },
        ],
        {
          duration: 1400 + Math.random() * 1200,
          delay: Math.random() * 400,
          easing: "ease-in",
        },
      );
      fall.onfinish = fall.oncancel = () => paper.remove();
    }
  }

  function updateSummary() {
    const choices = Object.fromEntries(new FormData(form));
    const specific = choices.dungeon === "Specific Dungeons";
    const runs = currentRuns(choices, specific);
    const assigned = specific ? assignedQuantity() : 0;
    const remaining = specific ? quantity - assigned : 0;
    dungeonPicker.hidden = !specific;
    dungeonProgress.value = assigned + " / " + quantity + " selected";
    for (const { name, decrease, increase, count } of dungeonRows) {
      const selected = dungeonCounts.get(name) ?? 0;
      count.value = selected;
      decrease.disabled = selected === 0;
      increase.disabled = remaining <= 0;
    }

    quantityOutput.value = quantity;
    less.disabled = quantity <= Math.max(1, assigned);
    more.disabled = quantity === maxQuantity;
    const bill = cartTotals();
    // The draft is separate until Done. Only confirmed keys qualify the cart.
    const subtotal = runRate(choices) * quantity;
    const total = discountedTotal(subtotal, quantity);
    const eligible = total < subtotal;
    const oldPrice = document.querySelector("#old-price");
    const saving = document.querySelector("#quote-saving");
    oldPrice.hidden = saving.hidden = !eligible;
    oldPrice.textContent = eligible ? money(subtotal) : "";
    saving.textContent = eligible ? "You save " + money(subtotal - total) : "";
    runPrice.value = money(total);
    document.querySelector("#quote-label").textContent =
      quantity +
      (quantity === 1 ? " key" : " keys") +
      (eligible ? " · " + rules.discount + "% off" : " · USD");
    keyPrice.textContent =
      "Base price: " +
      money(keyRates[Number(choices.level) - 7] * 100) +
      " per key";
    for (const pack of packs) {
      const size = Number(pack.dataset.keys);
      pack.setAttribute("aria-pressed", String(size === quantity));
      pack.disabled = size < assigned;
      pack.title = pack.disabled ? "Reduce selected dungeon counts first" : "";
    }
    progress.max = threshold;
    progress.value = Math.min(quantity, threshold);
    offer.classList.toggle("active", eligible);
    const needed = threshold - quantity;
    offer.textContent = eligible
      ? "✦ " + quantity + " keys · " + rules.discount + "% off unlocked!"
      : quantity +
        "/" +
        threshold +
        " · " +
        needed +
        " more " +
        (needed === 1 ? "key" : "keys") +
        " for " +
        rules.discount +
        "% off";
    const savings = document.querySelector("#savings");
    savings.hidden = !bill.discount;
    savings.textContent = bill.discount
      ? "Subtotal " +
        money(bill.subtotal) +
        " · " +
        rules.discount +
        "% off −" +
        money(bill.discount)
      : "";

    const limitReached = runs.some((run) => {
      let count = run.quantity;
      for (const group of cart) {
        if (group === editing) continue;
        if (
          group.level === run.level &&
          group.trader === run.trader &&
          group.run === run.run
        ) {
          count +=
            group.runs.find((item) => item.dungeon === run.dungeon)?.quantity ??
            0;
        }
      }
      return count > maxQuantity;
    });
    draftFeedback.textContent = limitReached
      ? "This run has reached the order limit."
      : "";
    draftFeedback.hidden = !limitReached;
    addRun.disabled = limitReached;
    place.disabled = cart.size === 0;
    emptyOrder.hidden = cart.size > 0;
    orderLines.hidden = cart.size === 0;

    const formatted = money(bill.total);
    if (price.value === formatted) return;

    price.value = formatted;
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for (const animation of price.getAnimations()) animation.cancel();
      price.animate(
        [
          { opacity: 0.55, transform: "translateY(3px)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: 200, easing: "ease-out" },
      );
    }
  }

  function setEditing(group) {
    editing = group;
    cancelEdit.hidden = !editing;
    document.querySelector("#config-title").textContent = editing
      ? "Edit your run"
      : "Configure your run";
  }

  function loadGroup(group) {
    setEditing(group);
    quantity = group?.quantity ?? 1;
    dungeonCounts.clear();
    if (group) {
      for (const name of ["level", "run", "trader", "dungeon"]) {
        form.elements[name].value = group[name];
      }
      if (group.dungeon === "Specific Dungeons") {
        for (const item of group.runs)
          dungeonCounts.set(item.dungeon, item.quantity);
      }
    }
    if (!group) form.reset();
  }

  cancelEdit.addEventListener("click", () => {
    loadGroup(null);
    renderCart();
    updateSummary();
  });

  // Store only selections. Restore prices from the current rate table.
  function saveCart() {
    try {
      const groups = [...cart].map(({ level, run, trader, dungeon, runs }) => ({
        level,
        run,
        trader,
        dungeon,
        counts: runs.map((item) => [item.dungeon, item.quantity]),
      }));
      if (groups.length) localStorage.setItem(cartKey, JSON.stringify(groups));
      else localStorage.removeItem(cartKey);
      saveStatus.textContent = "Saved on this device";
      saveStatus.hidden = !cart.size;
    } catch {
      saveStatus.textContent = "Could not save changes on this device.";
      saveStatus.hidden = false;
    }
  }

  function restoreCart() {
    try {
      const saved = JSON.parse(localStorage.getItem(cartKey) ?? "[]");
      if (!Array.isArray(saved)) throw new Error("Invalid cart");
      for (const item of saved) {
        if (!item || !Array.isArray(item.counts)) continue;
        const { level, run, trader, dungeon } = item;
        const choices = { level, run, trader, dungeon };
        if (
          !Object.entries(choices).every(([name, value]) =>
            [...form.elements[name]].some(
              (input) => !input.disabled && input.value === value,
            ),
          )
        )
          continue;
        if (
          !item.counts.every(
            (pair) =>
              Array.isArray(pair) &&
              pair.length === 2 &&
              (pair[0] === "Random" ||
                (dungeon === "Specific Dungeons" &&
                  specificDungeons.includes(pair[0]))) &&
              Number.isInteger(pair[1]) &&
              pair[1] > 0,
          )
        )
          continue;
        const counts = new Map(item.counts);
        const size = [...counts.values()].reduce((sum, n) => sum + n, 0);
        if (!size || size > maxQuantity || counts.size !== item.counts.length)
          continue;
        const unitPrice = runRate(choices, counts);
        const runs = [...counts].map(([name, n]) => ({
          ...choices,
          dungeon: name,
          quantity: n,
          unitPrice,
        }));
        cart.add({
          ...choices,
          quantity: size,
          runs,
          subtotal: orderTotal(runs),
        });
      }
      if (cart.size) {
        saveStatus.textContent = "Restored from this device";
        saveStatus.hidden = false;
      }
    } catch {
      saveStatus.textContent = "Could not load the saved cart.";
      saveStatus.hidden = false;
    }
  }

  function renderCart() {
    orderLines.replaceChildren();
    for (const run of cart) {
      const line = document.createElement("li");
      const description = document.createElement("div");
      const title = document.createElement("strong");
      const options = document.createElement("small");
      const actions = document.createElement("div");
      const subtotal = document.createElement("strong");
      const remove = document.createElement("button");
      title.textContent = "+" + run.level + " × " + run.quantity;
      options.textContent = runOptions(run);
      subtotal.textContent = money(run.subtotal);
      const controls = document.createElement("div");
      controls.className = "line-actions";
      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = "Edit";
      edit.setAttribute(
        "aria-label",
        "Edit " + title.textContent + " (" + options.textContent + ")",
      );
      line.classList.toggle("editing", run === editing);
      edit.addEventListener("click", () => {
        loadGroup(run);
        renderCart();
        updateSummary();
        form
          .querySelector("input[name=level]:checked")
          .focus({ preventScroll: true });
        form.scrollIntoView({ block: "start" });
      });
      remove.type = "button";
      remove.textContent = "Remove";
      remove.setAttribute(
        "aria-label",
        "Remove " + title.textContent + " (" + options.textContent + ")",
      );
      remove.addEventListener("click", () => {
        cart.delete(run);
        saveCart();
        if (editing === run) {
          loadGroup(null);
        }
        renderCart();
        updateSummary();
        const next =
          orderLines.querySelector("button") ??
          form.querySelector("input[name=level]:checked");
        next.focus();
        status.textContent =
          "Removed " + title.textContent + " from your order.";
      });
      description.append(title, options);
      controls.append(edit, remove);
      actions.append(subtotal, controls);
      line.append(description, actions);
      orderLines.append(line);
    }
  }

  function changeQuantity(delta) {
    const specific = form.elements.dungeon.value === "Specific Dungeons";
    const minimum = Math.max(1, specific ? assignedQuantity() : 0);
    const before = quantity;
    quantity = Math.max(minimum, Math.min(maxQuantity, quantity + delta));
    if (before < threshold && quantity >= threshold) celebrate();
    updateSummary();
  }

  addChoices(
    document.querySelector("#levels"),
    "level",
    keyRates.map((_, i) => i + 7),
    15,
    "+",
  );
  addChoices(
    document.querySelector("#traders"),
    "trader",
    ["No Loot", 1, 2, 3, 4],
    "No Loot",
  );
  const dungeonRows = [...specificDungeons, "Random"].map(createDungeonRow);
  form.addEventListener("change", (event) => {
    if (event.target.name === "dungeon") {
      const assigned = assignedQuantity();
      if (
        event.target.value === "Random" &&
        assigned > 0 &&
        assigned < quantity
      ) {
        form.elements.dungeon.value = "Specific Dungeons";
        fillRandom();
        return;
      }
      dungeonCounts.clear();
    }
    updateSummary();
  });
  window.addEventListener("pageshow", updateSummary);
  less.addEventListener("click", () => changeQuantity(-1));
  more.addEventListener("click", () => changeQuantity(1));
  for (const pack of packs) {
    pack.addEventListener("click", () =>
      changeQuantity(Number(pack.dataset.keys) - quantity),
    );
  }
  addRun.addEventListener("click", () => {
    if (addRun.disabled) return;
    const choices = Object.fromEntries(new FormData(form));
    const runs = currentRuns(choices, choices.dungeon === "Specific Dungeons");
    const group = { ...choices, quantity, runs, subtotal: orderTotal(runs) };
    if (editing) Object.assign(editing, group);
    else cart.add(group);
    saveCart();
    status.textContent =
      (editing ? "Updated " : "Added ") +
      quantity +
      " × +" +
      choices.level +
      ".";
    setEditing(null);
    renderCart();
    updateSummary();
    addRun.focus({ preventScroll: true });
  });
  for (const s of services.filter((x) => x.level && !x.active)) {
    const el = form.querySelector('[name=level][value="' + s.level + '"]');
    el.disabled = true;
    if (el.checked) {
      const first = form.querySelector("[name=level]:not(:disabled)");
      if (!first) throw Error();
      el.defaultChecked = false;
      first.defaultChecked = true;
      first.checked = true;
    }
  }
  restoreCart();
  renderCart();
  updateSummary();

  place.addEventListener("click", () => {
    const lines = document.querySelector("#review-lines");
    const bill = cartTotals();
    const message = [
      "**Mythic+ Estimate • " +
        bill.count +
        (bill.count === 1 ? " key**" : " keys**"),
    ];
    lines.replaceChildren();
    for (const run of cart.values()) {
      const line = document.createElement("li");
      const description = document.createElement("div");
      const options = document.createElement("small");
      const subtotal = document.createElement("strong");
      description.textContent = "+" + run.level + " × " + run.quantity;
      options.textContent = runOptions(run);
      description.append(options);
      subtotal.textContent = money(run.subtotal);
      line.append(description, subtotal);
      lines.append(line);
      message.push(
        "• +" +
          run.level +
          " × " +
          run.quantity +
          " | " +
          runOptions(run) +
          " | " +
          subtotal.textContent,
      );
    }
    document.querySelector("#review-total").value = price.value;
    const savings = document.querySelector("#review-savings");
    savings.hidden = !bill.discount;
    savings.textContent = document.querySelector("#savings").textContent;
    if (bill.discount) message.push(savings.textContent);
    message.push("**Total: " + money(bill.total) + " USD**");
    copyText.value = message.join("\n");
    copyText.hidden = true;
    copyStatus.textContent = "Copy this estimate for your records.";
    review.showModal();
  });

  const copyText = document.querySelector("#copy-text");
  const copyStatus = document.querySelector("#copy-status");
  document.querySelector("#copy").addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(copyText.value);
    } catch {
      copyText.hidden = false;
      copyText.select();
      if (!document.execCommand("copy")) {
        copyStatus.textContent = "Select the text below and copy it manually.";
        return;
      }
    }
    copyText.hidden = true;
    copyStatus.textContent = "Estimate copied. No booking was made.";
  });

  document.querySelector("#checkout").onclick = () => {
    saveCart();
    if (embedded) {
      review.close();
      window.parent.postMessage("fast-order-checkout", location.origin);
    } else location.href = "/checkout";
  };
}
configureStore().catch(() => {
  document.querySelector(".preview-note#save-status").hidden = false;
  document.querySelector("#save-status").textContent =
    "Store offline. Start the local server and reload.";
});

import { boosterOrder } from "../lib/business.mjs";
import { orderSummary } from "../lib/summary.mjs";
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
const origin = "http://127.0.0.1:3012";
const server = spawn(
  process.execPath,
  ["node_modules/next/dist/bin/next", "start", "-H", "127.0.0.1", "-p", "3012"],
  {
    windowsHide: true,
    stdio: "inherit",
    env: {
      ...process.env,
      APP_URL: origin,
      DATA_DIR: ".data/test2",
      DATABASE_URL: "",
      TEST_MEMORY: "1",
      DISCORD_WEBHOOK: "",
    },
  },
);
after(() => server.kill());
for (let i = 0; i < 50; i++) {
  if (server.exitCode !== null) throw Error("Test server failed");
  try {
    const r = await fetch(origin + "/api/shop?action=catalog");
    if (r.ok) break;
  } catch {}
  await sleep(300);
}
const users = JSON.parse(fs.readFileSync(".data/test2/accounts.json"));
function client() {
  let cookie = "";
  return async (action, data = {}, reject = false) => {
    if (action === "file")
      return (
        await fetch(origin + "/api/shop?action=file&id=" + data, {
          headers: { cookie },
        })
      ).status;
    const res = await fetch(origin + "/api/shop", {
      method: "POST",
      headers: { origin, cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ ...data, action }),
    });
    const body = await res.json();
    if (res.headers.has("set-cookie"))
      cookie = res.headers.get("set-cookie").split(";")[0];
    if (reject === "race") return res.ok;
    assert.equal(res.ok, !reject, action + ": " + String(body.error));
    return body;
  };
}
test("guest checkout keeps payment status private and retries the same order", async () => {
  const endpoint = origin + "/api/guest-checkout";
  let cookie = "";
  async function send(body, session = cookie) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { origin, cookie: session, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    return { ok: response.ok, data: await response.json() };
  }
  const cart = {
    region: "EU",
    groups: [{
      level: "7", quantity: 1, run: "Timer", trader: "No Loot", dungeon: "Random", counts: [["Random", 1]],
    }],
  };
  assert.equal((await fetch(origin + "/checkout")).status, 200);
  const quote = await send({ action: "quote", ...cart });
  assert.equal(quote.data.demo, true);
  assert.equal(quote.data.total, 3190);
  const purchase = {
    action: "create", ...cart, faction: "Horde", battleTag: "Hero#1234",
    request: crypto.randomUUID().replaceAll("-", ""),
    total: quote.data.total,
  };
  assert.equal((await send({ ...purchase, total: 1 })).ok, false);
  assert.equal((await send({ ...purchase, mode: "live" })).ok, false);
  const order = await send(purchase);
  assert.equal(order.ok, true, order.data.error);
  assert.deepEqual((await send(purchase)).data, order.data);
  const status = { action: "status", id: order.data.id };
  assert.equal((await send(status)).data.status, "Paid");
  assert.equal((await send(status, "")).ok, false);
});

test("purchase, role isolation, evidence, chat, accounting and duplicate protection", async () => {
  const [a, b, c] = users.map(client);
  for (const [i, fn] of [a, b, c].entries()) await fn("login", users[i]);
  const worker = (await b("state")).user.id;
  const groups = [
    {
      level: "7",
      quantity: 1,
      run: "Timer",
      trader: "No Loot",
      dungeon: "Random",
      counts: [["Random", 1]],
    },
  ];
  const payload = {
    groups,
    region: "EU",
    email: "demo@example.com",
    faction: "Horde",
    battleTag: "Hero#1234",
    gameCharacter: "Hero-Realm",
    request: crypto.randomUUID(),
  };
  const { total } = await c("quote", payload);
  assert.equal(total, 3190);
  await c("create", { ...payload, total: 1 }, true);
  const { id } = await c("create", { ...payload, total });
  assert.equal((await c("create", { ...payload, total })).id, id);
  await b("assign", { id, worker }, true);
  await c("pay", { id, ref: "a", fee: 0 }, true);
  assert.equal((await c("state")).orders[0].status, "Paid");
  await a("pay", { id, ref: "manual", fee: 100 }, true);
  const listing = (await b("state")).available[0];
  assert.equal(listing.id, id);
  assert.deepEqual(Object.keys(listing).sort(), [
    "created",
    "faction",
    "id",
    "pay",
    "region",
    "runs",
  ]);
  await c("claim", { id }, true);
  await a("assign", { id, worker });
  await b("claim", { id }, true);
  const job = (await b("state")).orders[0];
  assert.equal(job.data.battleTag, payload.battleTag);
  assert.equal(job.data.gameCharacter, "Hero-Realm");
  assert.equal(job.data.email, undefined);
  assert.equal(job.data.character, undefined);
  assert.equal(job.buyer, undefined);
  assert.equal(job.data.total, undefined);
  assert.equal(job.payment, undefined);
  assert.equal((await c("state")).orders[0].data.pay, undefined);
  await b("start", { id });
  await b("chat", { id, private: true, body: "private" });
  await c("chat", { id, body: "hi" });
  const identity = (await c("state")).user;
  const hidden = await b("state");
  const msg = hidden.messages.at(-1);
  assert.equal(msg.name, "Customer");
  assert.equal(msg.sender, undefined);
  assert.equal(msg.seen, undefined);
  assert.equal(hidden.events[0].actor, undefined);
  for (const value of [payload.email, identity.name, identity.email])
    assert.ok(!JSON.stringify(hidden).includes(value));
  const full = await a("state");
  assert.equal(full.messages.at(-1).name, identity.name);
  assert.equal(full.orders[0].data.email, payload.email);
  assert.equal(
    boosterOrder({
      data: { character: "Legacy name", email: "legacy@demo.test", runs: [] },
    }).data.character,
    undefined,
  );
  assert.equal(
    (await c("state")).messages.filter((m) => m.oid === id).length,
    1,
  );
  await b("read", { id });
  await c("dispute", { id, reason: "test" });
  await a("resolve", { id, reason: "ok" });
  await b("proof", { id, index: 0, result: "Untimed" }, true);
  const file =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a4GUAAAAASUVORK5CYII=";
  await b("chat", { id, body: "staff", private: true, file }, true);
  await c("chat", { id, body: "test", file }, true);
  await c("chat", { id, body: "تمام 👍" });
  assert.equal((await b("state")).messages.at(-1).body, "تمام 👍");
  await c("stageProof", { id, file }, true);
  await b("stageProof", { id, file: "invalid" }, true);
  const photo = (await b("stageProof", { id, file })).file;
  await b("deliver", { id, photos: [], result: "Timed" }, true);
  await b("deliver", { id, photos: [photo], result: "Untimed" }, true);
  await b("deliver", { id, photos: [photo, 999999], result: "Timed" }, true);
  assert.equal(await c("file", photo), 400);
  assert.equal((await c("state")).orders[0].status, "In progress");
  await b("deliver", { id, photos: [photo], result: "Timed" });
  assert.equal(await c("file", photo), 200);
  await b("deliver", { id, photos: [photo], result: "Timed" }, true);
  await a("redo", { id });
  const another = (await b("stageProof", { id, file })).file;
  await b("deliver", { id, photos: [another], result: "Timed" });
  assert.equal(
    (await c("state")).orders[0].data.previousDeliveries[0].photos[0],
    photo,
  );
  await b("complete", { id }, true);
  await c("complete", { id });
  await c("complete", { id }, true);
  await c("rate", { id, rating: 5, comment: "OK" });
  const { balance } = await b("state");
  assert.equal(balance, job.data.pay);
  const w = { amount: balance, destination: "test" };
  await b("withdraw", w);
  await b("withdraw", w, true);
  const payout = (await a("state")).payouts[0].id;
  await a("payout", { payout, ref: "test" });
  await a("payout", { payout, ref: "test" }, true);
  assert.equal((await b("state")).balance, 0);
  const member = (await c("state")).user.id;
  await a("credit", { member, amount: 500, reason: "test" });
  const fresh = {
    ...payload,
    credit: true,
    total: total - 500,
    request: crypto.randomUUID(),
  };
  const newOrder = await c("create", fresh);
  assert.equal((await c("state")).credits, 0);
  await c("cancel", newOrder);
  assert.equal((await c("state")).credits, 500);
  await c("ticket", { body: "Question" });
  const ticket = (await a("state")).tickets[0].id;
  await a("answer", { answer: "Resolved", ticket });
  assert.equal((await c("state")).tickets[0].answer, "Resolved");
  await a("service", { title: "New product", sale: 7500, pay: 2500 });
  const service = (await a("state")).services.at(-1).id;
  assert.equal(
    (await c("quote", { groups: [{ service, quantity: 2 }], region: "US" }))
      .total,
    15000,
  );
  await a("coupon", { code: "DEMO", days: 1, percent: 10 });
  assert.equal((await c("quote", { ...payload, code: "DEMO" })).total, 2871);
  const other = client();
  await other("register", {
    email: "other@test.demo",
    name: "Other",
    password: crypto.randomUUID(),
    role: "owner",
  });
  assert.equal((await other("state")).orders.length, 0);
  await other("chat", { id, body: "test" }, true);
  await other("service", { title: "Invalid", sale: 1, pay: 1 }, true);
});
test("mobile storefront, login, checkout and dashboard", async () => {
  const browser = await chromium.launch({
    executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true,
  });
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } });
    p.setDefaultTimeout(7000);
    p.on("pageerror", (e) => console.log(e.message));
    await p.goto(origin);
    await p.click("#more");
    await p.click("#more");
    await p.click("#add-run");
    await p.click("#place");
    await p.click("#checkout");
    await p.waitForURL(origin + "/checkout");
    await p.selectOption("[name=faction]", "Alliance");
    await p.fill("[name=battleTag]", "Hero#1245");
    await p.getByRole("button", { name: "Preview Binance Pay" }).click();
    await p.getByRole("heading", { name: "Binance Pay preview" }).waitFor();
    assert.equal(new URL(p.url()).searchParams.has("order"), false);
    await p.getByRole("button", { name: "Back to checkout" }).click();
    assert.equal(await p.locator("[name=battleTag]").inputValue(), "Hero#1245");
    await p.getByRole("button", { name: "Preview RedotPay" }).click();
    await p.getByRole("heading", { name: "RedotPay preview" }).waitFor();
    await p.getByText("Crypto wallet (simulated)", { exact: true }).waitFor();
    await p.getByRole("button", { name: "Confirm test payment" }).click();
    await p.getByText("Paid", { exact: true }).waitFor();
    assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
    await p.screenshot({ path: ".data/check.png" });
    await p.goto(origin + "/login");
    await p.fill("[name=email]", users[2].email);
    await p.fill("[name=password]", users[2].password);
    await p.click("form button.primary");
    await p.waitForURL(origin + "/dashboard");
    await p.goto(origin + "/dashboard?checkout=1");
    await p.selectOption("[name=faction]", "Alliance");
    await p.fill("[name=gameCharacter]", "Ranger-Realm");
    await p.fill("[name=battleTag]", "Hero#1245");
    await p.click("form button.primary");
    await p.getByText("Paid", { exact: true }).waitFor();
    await p.locator("nav button").first().waitFor();
    assert.equal(await p.locator("nav button").first().innerText(), "Home");
    await p.getByRole("button", { name: "Home", exact: true }).click();
    const frame = p.frameLocator(".store-frame");
    await frame.locator("#add-run").waitFor();
    await p.locator("nav button").filter({ hasText: "Orders" }).click();
    await p.locator(".order").first().waitFor();
    await p.goto(origin + "/dashboard");
    await frame.locator("#add-run").click();
    await frame.locator("#place").click();
    await frame.locator("#checkout").click();
    await p.locator("[name=battleTag]").waitFor();
    await p.locator("nav .current").filter({ hasText: "Checkout" }).waitFor();
    const login = await browser.newPage();
    await login.goto(origin + "/login");
    await login.fill("[name=email]", users[2].email);
    await login.fill("[name=password]", users[2].password);
    await login.click("form button.primary");
    await login.waitForURL(origin + "/dashboard");
    await login.frameLocator(".store-frame").locator("#add-run").waitFor();
    await login.getByRole("button", { name: "Home", exact: true }).waitFor();
    await login.screenshot({ path: ".data/home-sidebar.png" });
    for (const i of [0, 1]) {
      const tab = await browser.newPage({
        viewport: { width: 1260, height: 800 },
      });
      await tab.goto(origin + (i ? "/booster" : "/admin"));
      await tab.fill("[name=email]", users[i].email);
      await tab.fill("[name=password]", users[i].password);
      await tab.click("form button.primary");
      if (i === 0) {
        await tab.locator(".order").first().waitFor();
        await tab.screenshot({ path: ".data/admin.png" });
        await tab.getByText("Pricing", { exact: true }).click();
        await tab.getByText("Service catalog").waitFor();
      } else {
        await tab
          .getByRole("heading", { level: 1, name: "Available Orders" })
          .waitFor();
        assert.match(
          await tab.locator("nav button").first().innerText(),
          /^Available Orders/,
        );
        await tab.reload();
        await tab.getByRole("button", { name: "Get Order" }).first().click();
        await tab.getByText("Start work", { exact: true }).waitFor();
        await tab.getByText("Hero#1245", { exact: true }).waitFor();
        await tab.locator("h2").filter({ hasText: "Ranger-Realm" }).waitFor();
        assert.ok(
          !(await tab.locator("main").innerText()).includes(users[2].email),
        );
        await tab.getByText("Start work", { exact: true }).click();
        await tab
          .locator(".order-summary")
          .filter({ hasText: "3 × Mythic +15" })
          .waitFor();
        assert.equal(await tab.locator(".chat input[type=file]").count(), 0);
        await tab.getByRole("button", { name: "Emoji", exact: true }).click();
        await tab.getByRole("button", { name: "👍", exact: true }).click();
        await tab.locator(".composer textarea").press("Enter");
        await tab.locator(".thread").getByText("👍", { exact: true }).waitFor();
        assert.equal(await tab.locator("input[name=photos]").count(), 0);
        await tab.getByText("Finish Order", { exact: true }).click();
        await tab.setInputFiles("input[name=photos]", [
          "assets/crest.png",
          "assets/key.png",
        ]);
        await tab.getByText("2 selected", { exact: true }).waitFor();
        await tab.getByText("Send delivery", { exact: true }).click();
        await tab.getByText("Review", { exact: true }).waitFor();
        assert.equal(await tab.locator(".proofs button").count(), 2);

        const before = tab.url();
        await tab.locator(".proofs button").nth(1).click();
        const gallery = tab.getByRole("dialog");
        await gallery.getByText("2 / 2").waitFor();
        const second = await gallery.locator("img").getAttribute("src");
        await tab.keyboard.press("ArrowLeft");
        await gallery.getByText("1 / 2").waitFor();
        assert.notEqual(
          await gallery.locator("img").getAttribute("src"),
          second,
        );
        await tab.keyboard.press("ArrowRight");
        await gallery.getByText("2 / 2").waitFor();
        await tab.keyboard.press("Escape");
        await gallery.waitFor({ state: "hidden" });
        assert.equal(tab.url(), before);
        assert.equal(tab.context().pages().length, 1);
        await p.goto(origin + "/dashboard?orders=1");
        await p.locator(".order").first().click();

        await p.locator(".proofs button").first().click();
        const mobile = p.getByRole("dialog");
        await mobile.getByLabel("Previous image").click();
        await mobile.getByText("2 / 2").waitFor();
        await mobile.getByLabel("Next image").click();
        await mobile.getByText("1 / 2").waitFor();
        await mobile.getByLabel("Close viewer").click();
        await mobile.waitFor({ state: "hidden" });
        assert.equal(await p.locator(".order-summary").count(), 1);
        await tab.getByRole("button", { name: "Orders", exact: true }).click();
        await tab.locator(".order").last().click();
        await tab.locator("section > .proofs button").waitFor();
        await tab.getByText("Previous delivery 1").click();
        await tab.locator("details .proofs button").waitFor();
      }
    }
  } finally {
    await browser.close();
  }
});
test("simultaneous claims have exactly one winner", async () => {
  const [admin, first, c, second] = [client(), client(), client(), client()];
  for (const [i, fn] of [admin, first, c].entries())
    await fn("login", users[i]);
  const details = {
    email: "second@demo.test",
    password: crypto.randomUUID(),
    name: "Second",
  };
  await second("register", details);
  const member = (await second("state")).user.id;
  await admin("member", { member, promote: true });
  await second("login", details);
  const payload = {
    groups: [
      {
        level: "7",
        quantity: 1,
        run: "Timer",
        trader: "No Loot",
        dungeon: "Random",
        counts: [["Random", 1]],
      },
    ],
    region: "US",
    email: "customer@demo.test",
    faction: "Alliance",
    battleTag: "Race#1234",
    total: 3190,
    request: crypto.randomUUID(),
  };
  await c("create", { ...payload, faction: "unknown" }, true);
  const { id } = await c("create", payload);
  for (const fn of [first, second])
    assert.ok((await fn("state")).available.some((x) => x.id === id));
  const results = await Promise.all(
    [first, second].map((fn) => fn("claim", { id }, "race")),
  );
  assert.equal(results.filter(Boolean).length, 1);
  await admin("assign", { id, worker: member }, true);
  const loser = results[0] ? second : first;
  assert.ok(!(await loser("state")).orders.some((x) => x.id === id));
  await loser("start", { id }, true);
  for (const fn of [first, second])
    assert.ok(!(await fn("state")).available.some((x) => x.id === id));
});

test("group keys by level, keep specs distinct and put random last", () => {
  const key = (dungeon) => ({
    title: "Mythic+ +20",
    options: "Timer · 3 traders",
    dungeon,
  });
  const runs = [
    ...Array(6).fill(key("Random")),
    key("Murder Row"),
    key("Voidscar Arena"),
    key("Ruby Life Pools"),
    key("Voidscar Arena"),
  ];
  assert.equal(
    orderSummary(runs),
    "10 × Mythic +20 · Timer · 3 traders · 1 × Murder Row, 2 × Voidscar Arena, 1 × Ruby Life Pools, 6 × Random",
  );
  assert.equal(
    orderSummary([...runs, { ...key("Random"), options: "No Loot" }]).match(
      /Mythic/g,
    ).length,
    1,
  );
});

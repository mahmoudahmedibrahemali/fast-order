import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { binanceReady, binancePay } from "../../lib/binance-pay.mjs";
import { createRedotPayment, redotPayReady } from "../../lib/redotpay.mjs";
import { transaction, demo, guestDemo, local } from "../../lib/db.mjs";
import { perform } from "../../lib/business.mjs";
import { ensure, integer } from "../../lib/quote.mjs";

export const config = { api: { bodyParser: { sizeLimit: "64kb" } } };

const hex = (value) => /^[a-f0-9]{32}$/.test(value ?? "");
const callbackKey = (id) => createHmac("sha256", process.env.BINANCE_PAY_SECRET)
  .update("guest-checkout-notification:" + id).digest("hex").slice(0, 32);

async function checkPayment(order) {
  const payment = order.data.binance;
  if (!payment || order.status !== "Pending payment") return order.status;
  const result = await binancePay("order/query", { merchantTradeNo: payment.trade });
  if (result.status !== "PAID")
    return ["EXPIRED", "CANCELED", "ERROR"].includes(result.status)
      ? "Payment expired or canceled" : order.status;

  ensure(
    result.merchantTradeNo === payment.trade &&
    result.prepayId === payment.prepayId &&
    result.currency === "USDT" &&
    Number(result.totalFee) === order.data.total / 100 &&
    typeof result.transactionId === "string" && /^[a-zA-Z0-9]{1,32}$/.test(result.transactionId),
    "Binance Pay details did not match this order.",
  );
  return transaction(async (q) => {
    const now = Date.now();
    const [updated] = await q(
      "update orders set status='Paid', payment=$1, data=data || $2::jsonb, updated=$3 where id=$4 and status='Pending payment' returning status",
      "binance-" + result.transactionId, JSON.stringify({ paidAt: now }), now, order.id,
    );
    if (updated) return updated.status;
    const [current] = await q("select status from orders where id=$1", order.id);
    return current.status;
  }, true);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const origin = new URL(process.env.APP_URL || "http://127.0.0.1:3000").origin;
  const live = !guestDemo && !local && origin.startsWith("https:");
  const methods = { binance: live && binanceReady(), redotpay: live && redotPayReady() };
  const testPayment = guestDemo || demo;
  try {
    ensure(req.method === "POST" && req.headers.host === new URL(origin).host, "Invalid request");
    if (req.query.notify) {
      const [rawId, key] = String(req.query.notify).split(".");
      const id = integer(Number(rawId), 1, 2147483647);
      ensure(methods.binance && hex(key) && timingSafeEqual(Buffer.from(key), Buffer.from(callbackKey(id))));
      const [order] = await transaction((q) =>
        q("select id,status,data from orders where id=$1", id),
      );
      ensure(order?.data.binance);
      await checkPayment(order);
      return res.json({ returnCode: "SUCCESS", returnMessage: null });
    }
    ensure(req.headers.origin === origin && req.headers["content-type"]?.startsWith("application/json"), "Invalid origin");
    const { action } = req.body;
    const guest = req.cookies.guest_checkout;
    if (action === "quote") {
      if (!hex(guest))
        res.setHeader("Set-Cookie", "guest_checkout=" + randomBytes(16).toString("hex") +
          "; Path=/api/guest-checkout; HttpOnly; SameSite=Lax; Max-Age=604800" +
          (origin.startsWith("https:") ? "; Secure" : ""));
      const quote = await transaction((q) => perform(q, { role: "customer" },
        { ...req.body, credit: false }));
      return res.json({ ...quote, available: methods.binance || methods.redotpay || testPayment, demo: testPayment, methods });
    }
    ensure(hex(guest), "Review your order first");
    const email = createHash("sha256").update(guest).digest("hex") + "@guest.invalid";
    if (action === "status") {
      const id = integer(req.body.id, 1, 2147483647);
      const [order] = await transaction((q) => q(
        "select o.id,o.status,o.data from orders o join members m on m.id=o.buyer where o.id=$1 and m.email=$2",
        id, email,
      ));
      ensure(order, "Order unavailable in this browser");
      const status = await checkPayment(order);
      const payment = order.data.redotpay ?? order.data.binance;
      return res.json({
        id, status, demo: !!order.data.simulated,
        checkoutUrl: status === "Pending payment" ? payment?.checkoutUrl : undefined,
        provider: order.data.redotpay ? "RedotPay" : "Binance Pay",
      });
    }
    const provider = req.body.provider ?? "binance";
    ensure(action === "create" && ["binance", "redotpay"].includes(provider) &&
      (testPayment || methods[provider]), "Online payment is currently unavailable");
    ensure(!req.body.mode || req.body.mode === (testPayment ? "test" : "live"), "Payment mode changed. Reload checkout to review your order.");
    ensure(hex(req.body.request), "Invalid order reference");
    ensure(Number.isSafeInteger(req.body.total) && req.body.total > 0, "Review your order total");
    const order = await transaction(async (q) => {
      const [buyer] = await q(
        "insert into members(email,role,name,enabled) values($1,'customer','Guest',false) on conflict(email) do update set email=excluded.email returning id",
        email,
      );
      const [existing] = await q("select id,buyer,status,data from orders where request=$1", buyer.id + "-" + req.body.request);
      if (existing) {
        ensure(testPayment || (existing.data.provider ?? "binance") === provider,
          "This order already uses another payment method.");
        return existing;
      }
      const { id } = await perform(q, { ...buyer, role: "customer", guest: true },
        { ...req.body, credit: false }, testPayment);
      const [created] = await q(
        "update orders set data=data || $1::jsonb where id=$2 returning id,buyer,status,data",
        JSON.stringify({ provider }), id,
      );
      return created;
    }, true);
    if (order.data.simulated) return res.json({ id: order.id, demo: true });
    ensure(order.status === "Pending payment" && order.data.total > 0, "Order cannot be paid online");

    const trade = createHash("sha256").update(guest + req.body.request).digest("hex").slice(0, 32);
    const returnUrl = origin + "/checkout?order=" + order.id;
    if (provider === "redotpay") {
      const payment = order.data.redotpay ?? await createRedotPayment({
        trade: "R" + trade.slice(1), buyer: order.buyer, total: order.data.total, returnUrl,
      });
      if (!order.data.redotpay)
        await transaction((q) => q("update orders set data=data || $1::jsonb where id=$2",
          JSON.stringify({ redotpay: payment }), order.id), true);
      return res.json({ id: order.id, checkoutUrl: payment.checkoutUrl });
    }
    const payment = order.data.binance ?? await binancePay("v3/order", {
      env: { terminalType: "WEB" },
      merchantTradeNo: trade,
      currency: "USDT",
      orderAmount: order.data.total / 100,
      description: "Mythic+ self-play service",
      goodsDetails: [{ goodsType: "02", goodsCategory: "6000", referenceGoodsId: "selfplay", goodsName: "Mythic+ self-play" }],
      returnUrl,
      cancelUrl: returnUrl,
      webhookUrl: origin + "/api/guest-checkout?notify=" + order.id + "." + callbackKey(order.id),
    });
    const checkout = new URL(payment.checkoutUrl);
    ensure(checkout.origin === "https://pay.binance.com" && !checkout.username && !checkout.password);
    if (!order.data.binance) {
      ensure(payment.currency === "USDT" && Number(payment.totalFee) === order.data.total / 100 &&
        typeof payment.prepayId === "string", "Unexpected Binance Pay amount");
      await transaction((q) => q(
        "update orders set data=data || $1::jsonb where id=$2",
        JSON.stringify({ binance: { trade, prepayId: payment.prepayId, checkoutUrl: checkout.href } }), order.id,
      ), true);
    }
    return res.json({ id: order.id, checkoutUrl: checkout.href });
  } catch (error) {
    if (req.query.notify)
      return res.status(400).json({ returnCode: "FAIL", returnMessage: "Payment could not be verified" });
    const message = error?.code || error instanceof TypeError || error?.name === "TimeoutError"
      ? "Checkout is temporarily unavailable." : error.message;
    return res.status(400).json({ error: message });
  }
}

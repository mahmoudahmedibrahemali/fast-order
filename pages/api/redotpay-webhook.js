import { randomUUID } from "node:crypto";
import { transaction, guestDemo, local } from "../../lib/db.mjs";
import { readRedotNotification } from "../../lib/redotpay.mjs";
import { ensure } from "../../lib/quote.mjs";

export const config = { api: { bodyParser: false } };

export default async function handler(req, res) {
  const requestId = randomUUID();
  res.setHeader("Cache-Control", "no-store");
  try {
    ensure(req.method === "POST" && !guestDemo && !local);
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      ensure(size <= 64 * 1024);
      chunks.push(chunk);
    }
    const event = readRedotNotification(req.headers, Buffer.concat(chunks));
    if (event.actionType === "ACQUIRER_PAY" && event.orderStatus === 2) {
      const trade = event.outerOrderSn ?? event.outerOrder;
      const serial = event.orderSn ?? event.preSn;
      ensure(typeof trade === "string" && /^R[a-f0-9]{31}$/.test(trade) &&
        typeof event.txId === "string" && /^[\w-]{1,80}$/.test(event.txId));
      await transaction(async (q) => {
        const [order] = await q(
          "select id,status,data from orders where data->'redotpay'->>'trade'=$1", trade,
        );
        ensure(order && order.data.redotpay.orderSn === serial && event.orderCurrency === "USD" &&
          Number(event.orderAmount) === order.data.total / 100);
        if (order.status !== "Pending payment") return;
        const now = Date.now();
        await q(
          "update orders set status='Paid',payment=$1,data=data || $2::jsonb,updated=$3 where id=$4 and status='Pending payment'",
          "redotpay-" + event.txId, JSON.stringify({ paidAt: now }), now, order.id,
        );
      }, true);
    }
    return res.json({ code: "SUCCESS", requestId });
  } catch {
    return res.status(400).json({ code: "FAIL", requestId, msg: "Payment could not be verified" });
  }
}

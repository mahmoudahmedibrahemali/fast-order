import { sign, verify } from "node:crypto";
import { ensure } from "./quote.mjs";

export function redotPayReady() {
  return !!(process.env.REDOTPAY_APP_KEY && process.env.REDOTPAY_PRIVATE_KEY &&
    process.env.REDOTPAY_PUBLIC_KEY && /^[1-9]\d*$/.test(process.env.REDOTPAY_PLATFORM_KEY_VERSION || "1"));
}

function pem(value) {
  return value.replaceAll("\\n", "\n");
}

export async function createRedotPayment({ trade, buyer, total, returnUrl }) {
  const path = "/openapi/v2/order/create";
  const timestamp = String(Date.now());
  const appKey = process.env.REDOTPAY_APP_KEY;
  const body = JSON.stringify({
    outerOrderSn: trade,
    outerUid: String(buyer),
    orderAmount: total / 100,
    orderCurrency: "USD",
    env: "WEB",
    orderDesc: "Mythic+ self-play service",
    redirectUrl: returnUrl,
  });
  const signature = sign("RSA-SHA256", Buffer.from(`POST ${path}\n${appKey}.${timestamp}.${body}`),
    pem(process.env.REDOTPAY_PRIVATE_KEY)).toString("base64");
  const response = await fetch("https://acquirer.redotpay.com" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-R-AK": appKey,
      "X-R-TS": timestamp,
      "X-R-KEY-VERSION": process.env.REDOTPAY_KEY_VERSION || "1",
      "X-R-Signature": signature,
    },
    body,
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  const result = await response.json();
  ensure(response.ok && result.code === "SUCCESS" && result.data, "RedotPay is temporarily unavailable.");
  const { orderSn, webUrl, h5Url, outerOrder, outerOrderSn } = result.data;
  const url = new URL(webUrl || h5Url);
  ensure(url.origin === "https://pay.redotpay.com" && !url.username && !url.password &&
    typeof orderSn === "string" && orderSn.length > 0 &&
    (outerOrderSn ?? outerOrder) === trade, "Unexpected RedotPay checkout details.");
  return { trade, orderSn, checkoutUrl: url.href };
}

export function readRedotNotification(headers, body) {
  const timestamp = headers["x-r-ts"];
  const signature = headers["x-r-signature"];
  ensure(redotPayReady() && typeof timestamp === "string" && /^\d{13}$/.test(timestamp) &&
    typeof signature === "string" && headers["x-r-key-version"] ===
      (process.env.REDOTPAY_PLATFORM_KEY_VERSION || "1"));
  const prefix = Buffer.from(`${process.env.REDOTPAY_APP_KEY}.${timestamp}.`);
  ensure(verify("RSA-SHA256", Buffer.concat([prefix, body]),
    pem(process.env.REDOTPAY_PUBLIC_KEY), Buffer.from(signature, "base64")));
  return JSON.parse(body.toString("utf8"));
}

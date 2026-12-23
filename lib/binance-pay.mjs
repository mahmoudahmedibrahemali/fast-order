import { createHmac, randomBytes } from "node:crypto";

export function binanceReady() {
  return Boolean(process.env.BINANCE_PAY_KEY && process.env.BINANCE_PAY_SECRET);
}

export async function binancePay(path, body) {
  const payload = JSON.stringify(body);
  const timestamp = String(Date.now());
  const nonce = randomBytes(16).toString("hex");
  const signature = createHmac("sha512", process.env.BINANCE_PAY_SECRET)
    .update([timestamp, nonce, payload, ""].join("\n"))
    .digest("hex")
    .toUpperCase();
  const response = await fetch("https://bpay.binanceapi.com/binancepay/openapi/" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "BinancePay-Timestamp": timestamp,
      "BinancePay-Nonce": nonce,
      "BinancePay-Certificate-SN": process.env.BINANCE_PAY_KEY,
      "BinancePay-Signature": signature,
    },
    body: payload,
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
  const result = await response.json();
  if (!response.ok || result.status !== "SUCCESS" || result.code !== "000000")
    throw new Error("Binance Pay is temporarily unavailable. Check your order status before trying again.");
  return result.data;
}

import assert from "node:assert/strict";
import { generateKeyPairSync, sign, verify } from "node:crypto";
import { test } from "node:test";
import { createRedotPayment, readRedotNotification } from "../lib/redotpay.mjs";

test("RedotPay signs checkout requests and rejects altered webhook bodies", async (t) => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  process.env.REDOTPAY_APP_KEY = "test-merchant";
  process.env.REDOTPAY_PRIVATE_KEY = privateKey.export({ type: "pkcs8", format: "pem" });
  process.env.REDOTPAY_PUBLIC_KEY = publicKey.export({ type: "spki", format: "pem" });
  const trade = "R0123456789abcdef0123456789abcde";
  t.mock.method(globalThis, "fetch", async (url, options) => {
    const path = new URL(url).pathname;
    assert.equal(path, "/openapi/v2/order/create");
    assert.equal(JSON.parse(options.body).orderAmount, 76);
    assert.equal(JSON.parse(options.body).orderCurrency, "USD");
    const message = `POST ${path}\ntest-merchant.${options.headers["X-R-TS"]}.${options.body}`;
    assert.ok(verify("RSA-SHA256", Buffer.from(message), publicKey,
      Buffer.from(options.headers["X-R-Signature"], "base64")));
    return Response.json({
      code: "SUCCESS",
      data: { outerOrderSn: trade, orderSn: "REDOT-1", h5Url: "https://pay.redotpay.com/checkout/test" },
    });
  });
  assert.equal((await createRedotPayment({
    trade, buyer: 1, total: 7600, returnUrl: "https://example.test/checkout?order=1",
  })).orderSn, "REDOT-1");

  const timestamp = String(Date.now());
  const body = Buffer.from('{ "outerOrderSn": "' + trade + '", "orderAmount": 76 }');
  const signature = sign("RSA-SHA256",
    Buffer.concat([Buffer.from(`test-merchant.${timestamp}.`), body]), privateKey);
  const headers = {
    "x-r-ts": timestamp,
    "x-r-key-version": "1",
    "x-r-signature": signature.toString("base64"),
  };
  assert.equal(readRedotNotification(headers, body).orderAmount, 76);
  assert.throws(() => readRedotNotification(headers, Buffer.from(body.toString().replace("76", "1"))));
  assert.throws(() => readRedotNotification({ ...headers, "x-r-key-version": "2" }, body));
});

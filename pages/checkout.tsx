import Head from "next/head";
import { useEffect, useRef, useState } from "react";

const cartKey = "fast-order.mythic.cart.v1";
const money = (cents: number) => (cents / 100).toFixed(2);

type Group = { quantity: number; counts?: [string, number][] };
type Bill = { total: number; available: boolean; demo: boolean; items: { title: string }[] };
type Receipt = { id: number; status: string; demo: boolean; checkoutUrl?: string };

async function checkoutApi<T>(data: object): Promise<T> {
  const response = await fetch("/api/guest-checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

export default function Checkout() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [region, setRegion] = useState("EU");
  const [code, setCode] = useState("");
  const [bill, setBill] = useState<Bill>();
  const [receipt, setReceipt] = useState<Receipt>();
  const [order, setOrder] = useState<number>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef("");

  useEffect(() => {
    const id = Number(new URLSearchParams(location.search).get("order"));
    if (Number.isSafeInteger(id) && id > 0) {
      setOrder(id);
      return;
    }
    try {
      const saved = JSON.parse(localStorage.getItem(cartKey) || "[]") as Group[];
      setGroups(saved.map((group) => ({
        ...group,
        quantity: group.counts?.reduce((total, [, count]) => total + count, 0) ?? group.quantity,
      })));
    } catch {
      setError("Your cart could not be loaded. Open the store to configure your order.");
    }
  }, []);

  useEffect(() => {
    if (order || !groups.length) return;
    let current = true;
    setBill(undefined);
    setError("");
    const timer = setTimeout(() => {
      checkoutApi<Bill>({ action: "quote", groups, region, code })
        .then((value) => { if (current) setBill(value); })
        .catch((err: Error) => { if (current) setError(err.message); });
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [groups, region, code, order]);

  async function refreshOrder(id: number) {
    setBusy(true);
    setError("");
    try {
      setReceipt(await checkoutApi<Receipt>({ action: "status", id }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (order && receipt?.id !== order) void refreshOrder(order);
  }, [order]);

  return (
    <>
      <Head><title>Guest checkout | Fast Order</title><link rel="stylesheet" href="/styles.css" /></Head>
      <div className="scene" aria-hidden="true"><div className="art" /></div>
      <header className="topbar">
        <div className="wrap topbar-inner">
          <a className="brand" href="/"><img src="/assets/crest.png" width={32} height={37} alt="" />Fast Order</a>
          <nav aria-label="Main navigation"><a className="current" href="/">← Back to store</a></nav>
        </div>
      </header>
      <main className="wrap checkout-page">
        <h1>Guest <em>checkout</em></h1>
        {error && <p role="alert">{error}</p>}
        {order ? (
          <section className="panel checkout-fields">
            <h2>Order #{order}</h2>
            <p role="status">{busy ? "Checking payment…" : receipt?.status}</p>
            {receipt?.demo && <p>Test payment. No funds were collected.</p>}
            {receipt?.checkoutUrl && <a className="gold-button checkout-action" href={receipt.checkoutUrl}>Continue to Binance Pay</a>}
            <button className="gold-button" disabled={busy} onClick={() => void refreshOrder(order)}>Refresh payment status</button>
          </section>
        ) : groups.length ? (
          <div className="layout checkout-layout">
            <section className="panel checkout-fields">
              <h2>Order summary</h2>
              {groups.map((group, index) => (
                <p key={index}>{group.quantity} × {bill?.items[index]?.title ?? "Mythic+ run"}</p>
              ))}
              {bill && <p className="total">Total <output>{money(bill.total)} <small>{bill.demo ? "USD (test)" : "USDT"}</small></output></p>}
              {bill && !bill.available && <p>Online payment is currently unavailable.</p>}
            </section>
            <section className="panel checkout-fields">
              <h2>Delivery details</h2>
              <form onSubmit={async (event) => {
                event.preventDefault();
                if (!bill?.available || busy) return;
                const data = Object.fromEntries(new FormData(event.currentTarget));
                request.current ||= crypto.randomUUID().replaceAll("-", "");
                setBusy(true);
                setError("");
                try {
                  const result = await checkoutApi<{ id: number; checkoutUrl?: string }>({
                    action: "create", groups, region, code, ...data, total: bill.total, request: request.current,
                  });
                  history.replaceState({}, "", "/checkout?order=" + result.id);
                  if (result.checkoutUrl) {
                    location.assign(result.checkoutUrl);
                  } else {
                    setReceipt({ id: result.id, status: "Paid", demo: true });
                    setOrder(result.id);
                    setBusy(false);
                  }
                } catch (err) {
                  setError((err as Error).message);
                  setBusy(false);
                }
              }}>
                <fieldset className="checkout-fields" disabled={busy}>
                  <label>Region <select value={region} onChange={(e) => { setBill(undefined); setRegion(e.target.value); }}>
                    <option>EU</option><option>US</option>
                  </select></label>
                  <label>Faction <select name="faction"><option>Horde</option><option>Alliance</option></select></label>
                  <label>BattleTag <input name="battleTag" required maxLength={64} placeholder="Hero#1234" /></label>
                  <label>Coupon <input value={code} maxLength={24} onChange={(e) => { setBill(undefined); setCode(e.target.value); }} /></label>
                  <button className="gold-button" disabled={!bill?.available}>
                    {bill?.demo ? "Place test order" : "Pay with Binance Pay"}
                  </button>
                </fieldset>
              </form>
            </section>
          </div>
        ) : <p>Your cart is empty.</p>}
      </main>
    </>
  );
}

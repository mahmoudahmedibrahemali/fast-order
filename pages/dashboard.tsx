import { orderSummary } from "../lib/summary.mjs";
import Head from "next/head";
import React, { useEffect, useState, useRef } from "react";
import {
  House,
  Smile,
  Send,
  LayoutDashboard,
  Users,
  Coins,
  Wallet,
  Bell,
  Settings,
  LogOut,
  ArrowRight,
  ShoppingBag,
  MessageSquare,
  ShieldCheck,
  ChevronLeft,
  ChevronRight,
  X,
  ChartColumn,
  ScrollText,
} from "lucide-react";
type Row = Record<string, any>;
const money = (n: number) => "$" + (n / 100).toFixed(2);
const date = (n: any) =>
  new Date(+n).toLocaleString("en-GB", {
    dateStyle: "medium",
    timeStyle: "short",
  });
const sum = (rows: Row[], fn: (r: Row) => number) =>
  rows.reduce((t, r) => t + fn(r), 0);
const cents = (n: string) => Math.round(Number(n) * 100);
const cartKey = "fast-order.mythic.cart.v1";
const closed = ["Completed", "Cancelled", "Refunded"];
const paths: Row = {
  customer: "/dashboard",
  booster: "/booster",
  owner: "/admin",
};
async function api(action: string, data: Row = {}) {
  const res = await fetch("/api/shop", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, action }),
  });
  const body = await res.json();
  if (!res.ok) throw Error(body.error || "Check your request");
  return body;
}
function Field({
  name,
  label,
  type = "text",
  value,
  optional = false,
  ...props
}: any) {
  return (
    <label>
      {label}
      <input
        name={name}
        type={type}
        defaultValue={value}
        required={!optional}
        {...props}
      />
    </label>
  );
}
function Amount({ name, label, value, min = 0.01 }: any) {
  return (
    <Field
      name={name}
      label={label}
      type="number"
      min={min}
      step=".01"
      value={value == null ? "" : (value / 100).toFixed(2)}
    />
  );
}
function Form({ submit, button, children, inline = false }: any) {
  return (
    <form
      className={inline ? "row" : "stack"}
      onSubmit={(e) => {
        e.preventDefault();
        const f = e.currentTarget;
        const data = Object.fromEntries(new FormData(f));
        Promise.resolve(submit(data)).then((ok) => {
          if (ok === true) f.reset();
        });
      }}
    >
      {children}
      <button className="primary">{button}</button>
    </form>
  );
}
function Stats({ items }: any) {
  return (
    <div className="stats">
      {Object.entries(items).map(([k, v]) => (
        <article key={k}>
          <small>{k}</small>
          <strong>{String(v)}</strong>
        </article>
      ))}
    </div>
  );
}
function Tag({ s }: any) {
  return <span className={"tag " + s.split(" ")[0]}>{s}</span>;
}
function ChatComposer({
  submit,
  staff,
}: {
  submit: (v: Row) => Promise<boolean>;
  staff: boolean;
}) {
  const [body, write] = useState("");
  const [picker, toggle] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  function insert(emoji: string) {
    const el = input.current!;
    const a = el.selectionStart,
      b = el.selectionEnd;
    const next = body.slice(0, a) + emoji + body.slice(b);
    if (next.length > 1500) return;
    write(next);
    el.focus();
    requestAnimationFrame(() =>
      el.setSelectionRange(a + emoji.length, a + emoji.length),
    );
  }
  return (
    <form
      className="composer"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = e.currentTarget;
        if (!body.trim()) return;
        if (await submit({ body, private: new FormData(f).has("private") })) {
          write("");
          toggle(false);
          f.reset();
          requestAnimationFrame(() => input.current?.focus());
        }
      }}
    >
      {picker && (
        <div className="emojis">
          {[
            "👋",
            "🙂",
            "😄",
            "😂",
            "😍",
            "😎",
            "🥳",
            "🤔",
            "😅",
            "👍",
            "👎",
            "👌",
            "🙏",
            "🤝",
            "❤️",
            "🔥",
            "⚔️",
            "🎉",
            "✅",
            "⏳",
            "🚀",
            "💪",
            "💯",
            "⭐",
          ].map((x) => (
            <button key={x} type="button" onClick={() => insert(x)}>
              {x}
            </button>
          ))}
        </div>
      )}
      <div className="compose-line">
        <button
          type="button"
          aria-label="Emoji"
          aria-expanded={picker}
          onClick={() => toggle(!picker)}
        >
          <Smile />
        </button>
        <textarea
          ref={input}
          value={body}
          onChange={(e) => write(e.target.value)}
          name="body"
          rows={2}
          maxLength={1500}
          dir="auto"
          placeholder="Write a message…"
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              e.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <button
          className="primary"
          disabled={!body.trim()}
          aria-label="Send message"
        >
          <Send />
        </button>
      </div>
      {staff && (
        <label>
          <input name="private" type="checkbox" /> Staff only
        </label>
      )}
    </form>
  );
}
function useImageViewer() {
  const [view, setView] = useState<{ urls: string[]; index: number } | null>(
    null,
  );
  const dialog = useRef<HTMLDialogElement>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  function show(urls: string[], index: number) {
    setView({ urls, index });
    dialog.current?.showModal();
  }
  function move(step: number) {
    setView((v) =>
      v
        ? { ...v, index: (v.index + step + v.urls.length) % v.urls.length }
        : null,
    );
  }
  const viewer = (
    <dialog
      className="photo-viewer"
      ref={dialog}
      aria-label="Image viewer"
      onClose={() => setView(null)}
      onClick={(e) => {
        if (e.target === e.currentTarget) dialog.current?.close();
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          move(e.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <button
        type="button"
        aria-label="Close viewer"
        className="viewer-close"
        onClick={() => dialog.current?.close()}
      >
        <X />
      </button>
      {view && (
        <>
          <img
            key={view.index}
            src={view.urls[view.index]}
            alt={"Image " + (view.index + 1)}
            onTouchStart={(e) => {
              const t = e.touches[0];
              start.current =
                e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null;
            }}
            onTouchEnd={(e) => {
              const a = start.current;
              start.current = null;
              if (!a) return;
              const t = e.changedTouches[0],
                dx = t.clientX - a.x,
                dy = t.clientY - a.y;
              if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy))
                move(dx < 0 ? 1 : -1);
            }}
          />
          <div className="viewer-controls">
            {view.urls.length > 1 && (
              <button
                type="button"
                aria-label="Previous image"
                onClick={() => move(-1)}
              >
                <ChevronLeft />
              </button>
            )}
            <span aria-live="polite">
              {view.index + 1} / {view.urls.length}
            </span>
            {view.urls.length > 1 && (
              <button
                type="button"
                aria-label="Next image"
                onClick={() => move(1)}
              >
                <ChevronRight />
              </button>
            )}
          </div>
        </>
      )}
    </dialog>
  );
  return { show, viewer };
}
function Gallery({ photos }: { photos: number[] }) {
  const { show, viewer } = useImageViewer();
  const urls = photos.map(proofURL);
  return (
    <>
      <div className="proofs">
        {urls.map((url, i) => (
          <button type="button" key={url} onClick={() => show(urls, i)}>
            <img loading="lazy" src={url} alt={"Screenshot " + (i + 1)} />
            View proof {i + 1}
          </button>
        ))}
      </div>
      {viewer}
    </>
  );
}
function DeliveryForm({
  timed,
  submit,
  progress,
}: {
  timed: boolean;
  submit: (v: Row) => Promise<boolean>;
  progress: string;
}) {
  const { show, viewer } = useImageViewer();
  const [expanded, expand] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    const links = files.map((f) => URL.createObjectURL(f));
    setUrls(links);
    return () => links.forEach((url) => URL.revokeObjectURL(url));
  }, [files]);
  if (!expanded)
    return (
      <button className="primary" onClick={() => expand(true)}>
        Finish Order
      </button>
    );
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        submit({ files, result: timed ? "Timed" : "Delivered" });
      }}
    >
      <label>
        Upload your screenshots · Select all at once
        <input
          name="photos"
          type="file"
          multiple
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => setFiles(Array.from(e.target.files || []))}
        />
      </label>
      <small>1–99 images · Up to 3 MB each · PNG, JPEG or WebP</small>
      {files.length > 0 && (
        <>
          <b>{files.length} selected</b>
          <div className="proofs">
            {urls.map((url, i) => (
              <div key={url} className="preview-image">
                <button type="button" onClick={() => show(urls, i)}>
                  <img src={url} alt={"Selected " + (i + 1)} />
                </button>
                <button
                  type="button"
                  onClick={() => setFiles(files.filter((_, j) => j !== i))}
                >
                  Remove ×
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      {viewer}
      {timed && (
        <label>
          <input type="checkbox" required /> All timed objectives were met
        </label>
      )}
      <button className="primary" disabled={!files.length || !!progress}>
        {progress || "Send delivery"}
      </button>
      <button
        type="button"
        onClick={() => {
          setFiles([]);
          expand(false);
        }}
      >
        Cancel
      </button>
    </form>
  );
}
function proofURL(file: number) {
  return "/api/shop?action=file&id=" + file;
}
function upload(file: File) {
  return new Promise<string>((resolve, reject) => {
    if (!file || file.size > 3000000)
      return reject(Error("Select an image under 3 MB"));
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(Error("Cannot read image"));
    r.readAsDataURL(file);
  });
}
export default function Dashboard() {
  const [state, set] = useState<any>(),
    [selectedPage, go] = useState(""),
    [selected, select] = useState(0),
    [error, alert] = useState(""),
    [busy, lock] = useState(false),
    [uploadProgress, reportUpload] = useState(""),
    [signup, register] = useState(false);
  const [query, search] = useState(""),
    [filter, choose] = useState("All"),
    [groups, cart] = useState<Row[]>([]),
    [bill, quote] = useState<Row>(),
    [region, area] = useState("EU"),
    [code, coupon] = useState(""),
    [secret, setup] = useState(""),
    [credit, useCredit] = useState(false),
    [period, range] = useState("All");
  const storeFrame = useRef<HTMLIFrameElement>(null);
  function showStorePage(next: string) {
    if (next === "Checkout") {
      try {
        const saved = JSON.parse(localStorage.getItem(cartKey) || "[]");
        cart(
          saved.map((g: Row) => ({
            ...g,
            quantity: sum(g.counts, (a) => a[1]),
          })),
        );
      } catch {
        cart([]);
      }
    }
    history.replaceState(
      {},
      "",
      next === "Checkout"
        ? "/dashboard?checkout=1"
        : next === "Orders"
          ? "/dashboard?orders=1"
          : "/dashboard",
    );
    select(0);
    go(next);
    alert("");
    window.scrollTo(0, 0);
  }
  const request = useRef(""),
    seq = useRef(0);
  async function refresh() {
    const n = ++seq.current;
    const data = await api("state");
    if (n === seq.current) set(data);
    return data;
  }
  useEffect(() => {
    request.current = crypto.randomUUID();
    const params = new URLSearchParams(location.search);
    if (params.has("checkout")) {
      try {
        cart(
          JSON.parse(localStorage.getItem(cartKey) || "[]").map((g: Row) => ({
            ...g,
            quantity: sum(g.counts, (a) => a[1]),
          })),
        );
      } catch {}
      go("Checkout");
    }
    if (params.has("orders")) go("Orders");
    const receive = (e: MessageEvent) => {
      if (
        e.origin === location.origin &&
        storeFrame.current &&
        e.source === storeFrame.current.contentWindow &&
        e.data === "fast-order-checkout"
      )
        showStorePage("Checkout");
    };
    window.addEventListener("message", receive);
    refresh().catch((e) => alert(e.message));
    const timer = setInterval(() => {
      if (!document.hidden)
        refresh().catch(() => alert("Connection lost. Reconnecting…"));
    }, 3500);
    return () => {
      clearInterval(timer);
      window.removeEventListener("message", receive);
    };
  }, []);
  const u = state?.user,
    admin = u?.role === "owner",
    worker = u?.role === "booster",
    customer = u?.role === "customer";
  const page =
    worker && (!selectedPage || selectedPage === "Checkout")
      ? "Available Orders"
      : selectedPage || (customer ? "Home" : "Orders");
  useEffect(() => {
    if (u) {
      const path = paths[u.role];
      if (location.pathname !== path)
        history.replaceState({}, "", path + (customer ? location.search : ""));
      if (!customer && page === "Checkout") go("Orders");
    }
  }, [u?.id]);
  useEffect(() => {
    let active = true;
    quote(undefined);
    if (customer && page === "Checkout" && groups.length) {
      const timer = setTimeout(
        () =>
          api("quote", { groups, region, code, credit })
            .then((v) => {
              if (active) {
                quote(v);
                alert("");
              }
            })
            .catch((e) => {
              if (active) alert(e.message);
            }),
        200,
      );
      return () => {
        active = false;
        clearTimeout(timer);
      };
    }
  }, [groups, region, code, credit, customer, page]);
  async function act(action: string, data: Row = {}, done?: (r: Row) => void) {
    if (busy) return false;
    lock(true);
    alert("");
    try {
      if (action === "deliver") {
        const files: File[] = data.files;
        if (
          !files.length ||
          files.length > 99 ||
          files.some(
            (f) =>
              f.size > 3000000 ||
              !f.size ||
              !["image/png", "image/jpeg", "image/webp"].includes(f.type),
          )
        )
          throw Error("Select 1–99 valid screenshots up to 3 MB each");
        const photos: number[] = [];
        for (const file of files) {
          reportUpload(
            "Uploading " + (photos.length + 1) + " / " + files.length,
          );
          const staged = await api("stageProof", {
            id: data.id,
            file: await upload(file),
          });
          photos.push(staged.file);
        }
        reportUpload("Submitting order…");
        data = { id: data.id, result: data.result, photos };
      }
      const r = await api(action, data);
      if (
        (action === "login" || action === "register") &&
        r.role === "customer" &&
        page !== "Checkout"
      ) {
        history.replaceState({}, "", "/dashboard");
        go("Home");
      }
      if (action === "logout") {
        location.assign("/login");
        return true;
      }
      await refresh();
      done?.(r);
      return true;
    } catch (e: any) {
      if (action === "claim" || action === "assign")
        await refresh().catch(() => {});
      alert(e.message);
      return false;
    } finally {
      reportUpload("");
      lock(false);
    }
  }
  const shell = (body: React.ReactNode) => (
    <>
      <Head>
        <title>{"Fast Order · " + (u?.role || "Workspace")}</title>
        <link rel="stylesheet" href="/portal.css" />
      </Head>
      {error && (
        <button role="alert" className="error" onClick={() => alert("")}>
          {error} ×
        </button>
      )}
      <fieldset disabled={busy}>{body}</fieldset>
    </>
  );
  const brand = (
    <a
      href={customer ? "/dashboard" : "/"}
      onClick={(e) => {
        if (customer) {
          e.preventDefault();
          showStorePage("Home");
        }
      }}
      className="brand"
    >
      <img src="/assets/crest.png" width="34" alt="" />
      Fast Order
    </a>
  );
  const chatViewer = useImageViewer();
  const thread = useRef<HTMLDivElement>(null);
  const lastMessage = state?.messages?.findLast((m: Row) => m.oid === selected);
  useEffect(() => {
    const el = thread.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [selected, lastMessage?.id]);
  if (!state) return shell(<main>Opening workspace…</main>);
  if (!u)
    return shell(
      <div className="auth">
        <section>
          {brand}
          <small>
            {state.local ? "LOCAL TEST · NO REAL PAYMENTS" : "ACCOUNT"}
          </small>
          <h1>{signup ? "Create account" : "Welcome back"}</h1>
          <Form
            submit={(d: Row) => act(signup ? "register" : "login", d)}
            button={signup ? "Register" : "Sign in"}
          >
            {signup && <Field name="name" label="Display name" />}
            <Field name="email" type="email" label="Email" />
            <Field
              name="password"
              label="Password"
              minLength={10}
              type="password"
            />
            {!signup && (
              <Field
                name="code"
                label="Authenticator code (if enabled)"
                optional
              />
            )}
          </Form>
          <a
            className="btn discord"
            href={
              state.discord
                ? "/api/shop?action=discord" +
                  (page === "Checkout" ? "&checkout=1" : "")
                : undefined
            }
          >
            Discord {state.discord ? "sign in" : "· not configured"}
          </a>
          <button onClick={() => register(!signup)}>
            {signup
              ? "Already registered? Sign in"
              : "Create a customer account"}
          </button>
        </section>
      </div>,
    );
  const orders: Row[] = state.orders,
    people: Row[] = state.members,
    payouts: Row[] = state.payouts;
  const name = (id: number) =>
    people.find((m) => m.id === id)?.name || "Unassigned";
  const o = orders.find((x) => x.id === selected),
    d = o?.data,
    s = o?.status;
  const open = (id: number) => {
    select(id);
    go("Orders");
    window.scrollTo(0, 0);
  };
  const update = (action: string, data: Row = {}) =>
    act(action, { ...data, id: selected });
  const actions = (action: string) => (data: Row) => update(action, data);
  const active = orders.filter((x) => !closed.includes(x.status)),
    finished = orders.filter((x) => x.status === "Completed");
  const earned = sum(finished, (x) => x.data.pay);
  const hasProof = (x: Row) =>
    x.data.delivery ||
    x.data.previousDeliveries?.length ||
    x.data.runs.some((r: Row) => r.proof);
  const unread = state.events.filter((e: Row) => !e.seen).length;
  const nav: any[] = [
    ...(customer ? [["Home", House]] : []),
    ...(worker ? [["Available Orders", ShoppingBag]] : []),
    ["Orders", LayoutDashboard],
    ...(customer ? [["Checkout", ShoppingBag]] : []),
    ...(admin
      ? [
          ["People", Users],
          ["Pricing", Coins],
          ["Reports", ChartColumn],
        ]
      : []),
    ...(!customer ? [["Payouts", Wallet]] : []),
    [admin ? "Activity" : "Notifications", admin ? ScrollText : Bell],
    ...(!worker ? [["Support", MessageSquare]] : []),
    ["Profile", Settings],
  ];
  const cards = admin
    ? {
        "Active orders": active.length,
        "Open over 24h": active.filter((x) => Date.now() - x.updated > 86400000)
          .length,
        "Awaiting assignment": orders.filter((x) => x.status === "Paid").length,
        Collected: money(
          sum(orders, (x) =>
            x.payment && x.status !== "Refunded" ? x.data.total : 0,
          ),
        ),
        "Pending payouts": payouts.filter((p) => p.status === "Pending").length,
      }
    : worker
      ? {
          "Assigned to me": active.length,
          "Under review": money(
            sum(active, (x) => (x.status === "Review" ? x.data.pay : 0)),
          ),
          Available: money(state.balance),
          Lifetime: money(earned),
        }
      : {
          "Active orders": active.length,
          Completed: finished.length,
          "Store credit": money(state.credits),
          "Awaiting review": orders.filter((x) => x.status === "Review").length,
        };
  const visible = orders.filter(
    (x) =>
      (filter === "All" || x.status === filter) &&
      (
        "#" +
        x.id +
        " " +
        (x.data.gameCharacter ||
          (!worker && x.data.character) ||
          x.data.battleTag ||
          "") +
        " " +
        orderSummary(x.data.runs) +
        " " +
        name(x.worker)
      )
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const chat = state.messages.filter((m: Row) => m.oid === selected);
  function orderDetails() {
    if (!o) return null;
    const legacy = d.runs.filter((r: Row) => r.proof);
    const canRedo =
      s === "Review" || (s === "Disputed" && d.previous === "Review");
    return (
      <>
        <div className="between">
          <button onClick={() => select(0)}>
            <ChevronLeft />
            All orders
          </button>
          <Tag s={s} />
        </div>
        <div className="columns order-workspace">
          <div className="stack">
            <section>
              <div className="between">
                <h2>
                  #{o.id}
                  {d.gameCharacter
                    ? " · " + d.gameCharacter
                    : !worker && d.character
                      ? " · " + d.character
                      : ""}
                </h2>
                <strong>{money(worker ? d.pay : d.total)}</strong>
              </div>
              <p>
                {[d.region, d.faction, "Self-play", d.schedule]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {d.battleTag && (
                <p>
                  Battle.net · <b>{d.battleTag}</b>
                </p>
              )}
              {!worker && d.email && <p>Email · {d.email}</p>}
              <p hidden={!d.simulated || worker}>
                {d.simulated &&
                  "Test payment confirmed automatically · No charge"}
              </p>
              <small>
                {date(o.created)}{" "}
                {admin && " · " + name(o.buyer) + " / " + name(o.worker)}
              </small>
              {!worker && (
                <p>
                  {o.payment
                    ? "Payment ref · " + o.payment
                    : "No charge recorded"}{" "}
                  {admin && " · Fees " + money(d.fee)}{" "}
                  {d.refund && " · Refund " + d.refund}
                </p>
              )}
              {d.reason && (
                <p>
                  Dispute · {d.reason} {d.resolution && " / " + d.resolution}
                </p>
              )}
              {d.rating && (
                <p>
                  ★ {d.rating}/5 · {d.comment}
                </p>
              )}
              {customer && s === "Pending payment" && (
                <p>
                  Local simulation only. The owner confirms a test reference
                  manually. Do not send money.
                </p>
              )}
              <div className="row">
                {customer && (
                  <button
                    onClick={() => {
                      cart(d.groups);
                      area(d.region);
                      coupon("");
                      request.current = crypto.randomUUID();
                      go("Checkout");
                    }}
                  >
                    Reorder
                  </button>
                )}
                {!worker &&
                  (s === "Pending payment" ||
                    (state.demo &&
                      d.simulated &&
                      s === "Paid" &&
                      !o.worker)) && (
                    <button
                      onClick={() =>
                        confirm("Cancel order?") && update("cancel")
                      }
                    >
                      Cancel order
                    </button>
                  )}
                {worker && ["Assigned", "Waiting for customer"].includes(s) && (
                  <button className="primary" onClick={() => update("start")}>
                    Start work
                  </button>
                )}
                {worker && s === "In progress" && (
                  <button onClick={() => update("wait")}>
                    Wait for customer
                  </button>
                )}
                {!worker && s === "Review" && (
                  <button
                    className="primary"
                    onClick={() =>
                      confirm("Approve delivery and release earnings?") &&
                      update("complete")
                    }
                  >
                    Approve delivery
                  </button>
                )}
              </div>
              {admin && s === "Pending payment" && (
                <Form
                  inline
                  button="Confirm payment"
                  submit={(v: Row) =>
                    update("pay", { ...v, fee: cents(v.fee) })
                  }
                >
                  <Field name="ref" label="Manual payment reference" />
                  <Amount name="fee" label="Fee USD" min={0} value={0} />
                </Form>
              )}
              {admin &&
                [
                  "Paid",
                  "Assigned",
                  "In progress",
                  "Waiting for customer",
                ].includes(s) &&
                !hasProof(o) && (
                  <Form
                    inline
                    button={o.worker ? "Reassign booster" : "Assign booster"}
                    key={o.worker || "open"}
                    submit={(v: Row) =>
                      update("assign", {
                        worker: +v.worker,
                        previousWorker: o.worker,
                      })
                    }
                  >
                    <label>
                      Booster · {money(d.pay)}
                      <select name="worker" required>
                        <option value="">Choose…</option>
                        {people
                          .filter((p) => p.role === "booster" && p.enabled)
                          .map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ·{" "}
                              {p.profile.online ? "Online" : "Offline"} ·{" "}
                              {p.email}
                            </option>
                          ))}
                      </select>
                    </label>
                  </Form>
                )}
              {admin && !closed.includes(s) && (
                <details>
                  <summary>Manage order</summary>
                  <Form inline button="Reschedule" submit={actions("schedule")}>
                    <Field
                      name="schedule"
                      label="New schedule"
                      value={d.schedule}
                    />
                  </Form>
                  {o.payment && (
                    <Form
                      inline
                      button="Record full refund"
                      submit={(v: Row) =>
                        confirm("Record refund and close without earnings?") &&
                        update("refund", v)
                      }
                    >
                      <Field name="ref" label="Refund reference" />
                    </Form>
                  )}
                </details>
              )}
              {customer && s === "Completed" && !d.rating && (
                <Form
                  button="Leave review"
                  submit={(v: Row) =>
                    update("rate", { ...v, rating: +v.rating })
                  }
                >
                  <Field
                    type="number"
                    min={1}
                    max={5}
                    name="rating"
                    label="Stars (1–5)"
                  />
                  <Field name="comment" label="Review" />
                </Form>
              )}
              {customer &&
                s !== "Disputed" &&
                s !== "Pending payment" &&
                !closed.includes(s) && (
                  <details>
                    <summary>Report an issue</summary>
                    <Form button="Open dispute" submit={actions("dispute")}>
                      <Field name="reason" label="What happened?" />
                    </Form>
                  </details>
                )}
              {admin && s === "Disputed" && (
                <Form button="Resolve & resume" submit={actions("resolve")}>
                  <Field name="reason" label="Resolution" />
                </Form>
              )}
            </section>
            <section>
              <h2>Order delivery</h2>
              <p className="order-summary">{orderSummary(d.runs)}</p>
              {legacy.length > 0 && (
                <>
                  <small>
                    Previously submitted ·{" "}
                    {legacy
                      .map((r: Row) =>
                        [r.actual, r.result].filter(Boolean).join(" · "),
                      )
                      .join(" | ")}
                  </small>
                  <Gallery photos={legacy.map((r: Row) => r.proof)} />
                </>
              )}
              {d.previousDeliveries?.map((v: Row, i: number) => (
                <details key={i}>
                  <summary>Previous delivery {i + 1}</summary>
                  <Gallery photos={v.photos} />
                </details>
              ))}
              {d.delivery && (
                <>
                  <small>
                    {d.delivery.result} · {date(d.delivery.stamp)}
                  </small>
                  <Gallery photos={d.delivery.photos} />
                </>
              )}
              {worker && s === "In progress" && (
                <DeliveryForm
                  timed={d.runs.some((r: Row) => r.timed)}
                  progress={uploadProgress}
                  submit={(v) => update("deliver", v)}
                />
              )}
              {admin && canRedo && (
                <button
                  onClick={() =>
                    confirm("Request a new delivery for the whole order?") &&
                    update("redo")
                  }
                >
                  Request resubmission
                </button>
              )}
            </section>
          </div>
          <section className="chat">
            <div className="chat-head">
              <span>
                <MessageSquare />
              </span>
              <div>
                <h2>Order chat · #{o.id}</h2>
                <small>Text and emoji only</small>
              </div>
            </div>
            {chatViewer.viewer}
            <div
              className="thread"
              ref={thread}
              role="log"
              aria-label="Order messages"
            >
              {!chat.length && (
                <div className="chat-empty">
                  <MessageSquare />
                  <b>Start the conversation</b>
                  <small>Coordinate your runs here</small>
                </div>
              )}
              {chat.map((m: Row) => (
                <article
                  key={m.id}
                  className={
                    m.private
                      ? "note"
                      : (worker ? m.mine : m.sender === u.id)
                        ? "mine"
                        : ""
                  }
                >
                  <small>
                    {m.private ? "Staff only · " : ""}
                    {worker && m.role === "customer"
                      ? "Customer"
                      : m.name + " · " + m.role}
                  </small>
                  <p dir="auto">{m.body}</p>
                  {m.attachment && (
                    <button
                      type="button"
                      onClick={() => {
                        const attachments = chat.filter(
                          (x: Row) => x.attachment,
                        );
                        chatViewer.show(
                          attachments.map((x: Row) => proofURL(x.attachment)),
                          attachments.findIndex((x: Row) => x.id === m.id),
                        );
                      }}
                    >
                      View attachment
                    </button>
                  )}
                  <small>
                    {date(m.stamp)}{" "}
                    {(worker ? m.readByOther : m.seen.length > 1) ? "✓✓" : "✓"}
                  </small>
                </article>
              ))}
            </div>
            {chat.some((m: Row) =>
              worker ? !m.read : !m.seen.includes(u.id),
            ) && <button onClick={() => update("read")}>Mark read</button>}
            <ChatComposer staff={!customer} submit={actions("chat")} />
          </section>
        </div>
      </>
    );
  }
  function checkout() {
    return (
      <div className="columns">
        <section>
          <h2>Order summary</h2>
          <details>
            <summary>Apply coupon</summary>
            <input
              aria-label="Coupon"
              value={code}
              onChange={(e) => coupon(e.target.value)}
            />
          </details>
          {groups.map((g, i) => (
            <article key={i} className="run">
              <div className="between">
                <b>
                  {g.quantity} × {bill?.items[i]?.title || g.level || "Service"}
                </b>
                <button onClick={() => cart(groups.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
              <p>
                {g.run}{" "}
                {g.counts?.map(([n, q]: any) => q + " × " + n).join(", ")}
              </p>
            </article>
          ))}
          <a
            className="btn"
            href="/dashboard"
            onClick={(e) => {
              e.preventDefault();
              showStorePage("Home");
            }}
          >
            Configure Mythic+ ↗
          </a>
          {state.services
            .filter((v: Row) => !v.level && v.active)
            .map((v: Row) => (
              <button
                key={v.id}
                onClick={() =>
                  cart([...groups, { service: v.id, quantity: 1 }])
                }
              >
                + {v.title} · {money(v.sale)}
              </button>
            ))}
        </section>
        <section>
          <h2>Self-play details</h2>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (!bill) return;
              const data = Object.fromEntries(new FormData(e.currentTarget));
              act(
                "create",
                {
                  ...data,
                  code,
                  groups,
                  region,
                  credit,
                  total: bill.total,
                  request: request.current,
                },
                (r) => {
                  if (location.search.includes("checkout"))
                    localStorage.removeItem(cartKey);
                  history.replaceState({}, "", "/dashboard?orders=1");
                  request.current = crypto.randomUUID();
                  cart([]);
                  coupon("");
                  open(r.id);
                },
              );
            }}
          >
            <Field
              name="email"
              type="email"
              label="Email"
              value={u.email}
              maxLength={180}
            />
            <label>
              Region
              <select value={region} onChange={(e) => area(e.target.value)}>
                <option>EU</option>
                <option>US</option>
              </select>
            </label>
            <label>
              Faction
              <select name="faction" required defaultValue="">
                <option value="" disabled>
                  Choose your faction
                </option>
                <option>Horde</option>
                <option>Alliance</option>
              </select>
            </label>
            <Field
              optional
              name="gameCharacter"
              label="In-game character (optional)"
              maxLength={64}
              list="saved-characters"
              placeholder="Character-Realm"
            />
            <datalist id="saved-characters">
              {u.profile.characters?.split(",").map((v: string, i: number) => (
                <option key={i} value={v.trim()} />
              ))}
            </datalist>
            <Field
              name="battleTag"
              label="Battle.net BattleTag"
              maxLength={64}
              placeholder="Hero#1234"
            />

            {state.credits > 0 && (
              <label>
                <input
                  type="checkbox"
                  checked={credit}
                  onChange={(e) => useCredit(e.target.checked)}
                />{" "}
                Apply store credit · {money(state.credits)}
              </label>
            )}
            {bill && (
              <>
                <small>
                  Subtotal {money(bill.subtotal)} · Savings{" "}
                  {money(bill.subtotal - bill.total - bill.credit)} · Credit{" "}
                  {money(bill.credit)}
                </small>
                <h2>Total {money(bill.total)} USD</h2>
              </>
            )}
            <small>
              {state.demo
                ? "Automatic test payment · No charge"
                : "Manual payment confirmation"}
            </small>
            <button disabled={!bill} className="primary">
              Place order <ArrowRight />
            </button>
          </form>
        </section>
      </div>
    );
  }
  function pricing() {
    const labels: Row = {
      timer: "Timed %",
      named: "Specific dungeon %",
      loot3: "3 traders %",
      loot4: "4 traders %",
      discount: "Bundle discount %",
      minimum: "Keys for discount",
      us: "US surcharge %",
    };
    return (
      <>
        <section>
          <h2>Pricing rules</h2>
          <Form
            inline
            button="Save rules"
            submit={(v: Row) =>
              act(
                "rules",
                Object.fromEntries(Object.entries(v).map(([k, n]) => [k, +n])),
              )
            }
          >
            {Object.keys(labels).map((k) => (
              <Field
                key={k}
                name={k}
                type="number"
                label={labels[k]}
                value={state.rules[k]}
                min={k === "minimum" ? 1 : 0}
                max="99"
              />
            ))}
          </Form>
        </section>
        <section>
          <h2>Coupons</h2>
          <Form
            inline
            button="Save coupon"
            submit={(v: Row) =>
              act("coupon", { ...v, days: +v.days, percent: +v.percent })
            }
          >
            <Field name="code" label="Code" />
            <Field name="percent" label="Discount %" type="number" />
            <Field name="days" label="Days valid" type="number" />
          </Form>
          {state.coupons.map((c: Row) => (
            <button
              key={c.code}
              onClick={() => act("coupon", { code: c.code, remove: true })}
            >
              {c.code} · {c.percent}% · {date(c.expires)} ×
            </button>
          ))}
        </section>
        <section>
          <h2>Service catalog</h2>
          <p>Fixed booster pay per unit. Changes apply to new orders only.</p>
          {[{}, ...state.services].map((v: Row) => (
            <Form
              key={[v.id, v.sale, v.pay, v.active].join("-")}
              inline
              button={v.id ? "Save" : "Add service"}
              submit={(x: Row) =>
                act("service", {
                  service: v.id,
                  title: x.title,
                  sale: cents(x.sale),
                  pay: cents(x.pay),
                  active: !!x.active,
                }).then((ok) => ok && !v.id)
              }
            >
              {v.id ? (
                <label>
                  {v.title}
                  <span>
                    <input
                      type="checkbox"
                      defaultChecked={v.active}
                      name="active"
                    />{" "}
                    Active
                  </span>
                </label>
              ) : (
                <Field name="title" label="New service" />
              )}
              <Amount name="sale" label="Sale USD" value={v.sale} />
              <Amount name="pay" label="Booster USD" value={v.pay} />
            </Form>
          ))}
        </section>
      </>
    );
  }
  function reports() {
    const rows = orders.filter(
      (x) =>
        x.payment &&
        (period === "All" || Date.now() - x.data.paidAt < +period * 86400000),
    );
    const sales = sum(rows, (x) => x.data.total),
      refunds = sum(rows, (x) => (x.status === "Refunded" ? x.data.total : 0)),
      fees = sum(rows, (x) => x.data.fee),
      cost = sum(rows, (x) => (x.status === "Refunded" ? 0 : x.data.pay));
    function download() {
      const csv = [
        "Order,Payment date,Status,Sale USD,Fees USD,Booster budget USD,Refund USD",
        ...rows.map((x) =>
          [
            x.id,
            new Date(+x.data.paidAt).toISOString(),
            x.status,
            x.data.total / 100,
            x.data.fee / 100,
            x.status === "Refunded" ? 0 : x.data.pay / 100,
            x.status === "Refunded" ? x.data.total / 100 : 0,
          ].join(","),
        ),
      ].join("\r\n");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      a.download = "fast-order.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
    return (
      <>
        <div className="row">
          <select value={period} onChange={(e) => range(e.target.value)}>
            <option>All</option>
            <option value="1">Last 24 hours</option>
            <option value="7">Last week</option>
            <option value="30">Last 30 days</option>
          </select>
          <button onClick={download}>Export CSV</button>
        </div>
        <Stats
          items={{
            Sales: money(sales),
            Refunds: money(refunds),
            Fees: money(fees),
            "Booster budget": money(cost),
            "Projected net": money(sales - refunds - fees - cost),
          }}
        />
        <section>
          <h2>Paid orders</h2>
          <p>
            By payment date. Projected net reserves booster pay including
            unfinished orders.
          </p>
          {rows.map((x) => (
            <button key={x.id} onClick={() => open(x.id)}>
              #{x.id} · {date(x.data.paidAt)} · {money(x.data.total)} ·{" "}
              {x.status}
            </button>
          ))}
        </section>
      </>
    );
  }
  return shell(
    <div className="workspace">
      <aside>
        {brand}
        <nav>
          {nav.map(([n, Icon]) => (
            <button
              className={page === n ? "current" : ""}
              key={n}
              onClick={() => {
                if (customer) {
                  if (page !== n) showStorePage(n);
                  else select(0);
                  return;
                }
                go(n);
                select(0);
                alert("");
                window.scrollTo(0, 0);
              }}
            >
              <Icon />
              {n}
              {n === "Available Orders" &&
                " · " + (state.available?.length || 0)}
              {["Activity", "Notifications"].includes(n) &&
                unread > 0 &&
                " · " + unread}
            </button>
          ))}
        </nav>
        <div className="identity">
          <small>{u.role}</small>
          <b>{u.name}</b>
          <button onClick={() => act("logout")}>
            <LogOut />
            Sign out
          </button>
        </div>
      </aside>
      {customer && page === "Home" && (
        <iframe
          ref={storeFrame}
          className="store-frame"
          title="Fast Order store"
          src="/index.html?embedded=1"
        />
      )}
      <main hidden={page === "Home"}>
        <header>
          <div>
            <small>
              {u.role} workspace ·{" "}
              {state.local ? "Local test" : "Manual payments"}
            </small>
            <h1>{page === "Orders" && o ? "Order #" + o.id : page}</h1>
          </div>
          {customer ? (
            <a
              href="/dashboard"
              className="btn primary"
              onClick={(e) => {
                e.preventDefault();
                showStorePage("Home");
              }}
            >
              <ShoppingBag />
              New order
            </a>
          ) : (
            <a href="/" className="btn">
              Store ↗
            </a>
          )}
        </header>
        {worker && page === "Available Orders" && (
          <section>
            <div className="between">
              <h2>Available Orders · {state.available?.length}</h2>
              <Tag s="Live" />
            </div>
            <p>BattleTag and character details appear after assignment.</p>
            {!state.available?.length && (
              <div className="empty">
                <ShoppingBag />
                <h2>No open orders</h2>
                <p>New orders appear here automatically.</p>
              </div>
            )}
            {state.available?.map((job: Row) => (
              <article className="run" key={job.id}>
                <div className="between">
                  <h2>
                    #{job.id} · {job.region}{" "}
                    {job.faction && " · " + job.faction}
                  </h2>
                  <strong>{money(job.pay)}</strong>
                </div>
                <small>
                  {date(job.created)} · {job.runs.length} runs
                </small>
                <p className="order-summary">{orderSummary(job.runs)}</p>
                <button
                  className="primary"
                  onClick={() =>
                    act("claim", { id: job.id }, (r) => open(r.id))
                  }
                >
                  Get Order <ArrowRight />
                </button>
              </article>
            ))}
          </section>
        )}
        {page === "Orders" &&
          (o ? (
            <React.Fragment key={o.id}>{orderDetails()}</React.Fragment>
          ) : (
            <>
              {worker && (
                <button
                  className="primary"
                  onClick={() => go("Available Orders")}
                >
                  Available Orders · {state.available?.length || 0}{" "}
                  <ArrowRight />
                </button>
              )}
              <Stats items={cards} />
              <section>
                <div className="between">
                  <h2>
                    {admin
                      ? "Order management"
                      : worker
                        ? "My assignments"
                        : "My orders"}
                  </h2>
                  <div className="row">
                    <input
                      type="search"
                      placeholder="Search orders"
                      value={query}
                      onChange={(e) => search(e.target.value)}
                    />
                    <select
                      value={filter}
                      onChange={(e) => choose(e.target.value)}
                    >
                      {Array.from(
                        new Set([
                          "All",
                          filter,
                          ...orders.map((x) => x.status),
                        ]),
                      ).map((n) => (
                        <option key={n}>{n}</option>
                      ))}
                    </select>
                  </div>
                </div>
                {!visible.length && (
                  <div className="empty">
                    <ScrollText size={36} />
                    <h2>No orders here yet</h2>
                    <p>
                      {worker
                        ? "Claim an available order or wait for an assignment."
                        : customer
                          ? "Configure a run in the store to get started."
                          : "New customer orders will appear here."}
                    </p>
                  </div>
                )}
                {visible.map((x) => (
                  <button
                    className="order"
                    key={x.id}
                    onClick={() => open(x.id)}
                  >
                    <span>
                      <b>
                        #{x.id} · {orderSummary(x.data.runs, true)}
                      </b>
                      <small>
                        {!closed.includes(x.status) &&
                          Date.now() - x.updated > 86400000 &&
                          "⚠ 24h+ · "}
                        {[
                          x.data.region,
                          x.data.gameCharacter || (!worker && x.data.character),
                          x.data.faction,
                        ]
                          .filter(Boolean)
                          .join(" · ")}{" "}
                        {admin && " · " + name(x.worker)}
                      </small>
                    </span>
                    <span>
                      {x.data.runs.length}{" "}
                      {x.data.runs.length === 1 ? "run" : "runs"}
                    </span>
                    <Tag s={x.status} />
                    <strong>{money(worker ? x.data.pay : x.data.total)}</strong>
                    <ArrowRight />
                  </button>
                ))}
              </section>
            </>
          ))}
        {page === "Checkout" && customer && checkout()}
        {admin && page === "People" && (
          <section>
            <h2>Accounts</h2>
            <p>
              Promote a registered account with no purchases to give it
              individual booster access.
            </p>
            {people.map((m) => {
              const jobs = finished.filter((x) => x.worker === m.id),
                ratings = jobs.filter((x) => x.data.rating);
              return (
                <article key={m.id} className="run">
                  <div className="between">
                    <b>
                      {m.name} · {m.role}
                    </b>
                    <Tag s={m.enabled ? "Active" : "Suspended"} />
                  </div>
                  <p>{m.email}</p>
                  {m.role === "booster" && (
                    <p>
                      {m.profile.online ? "Online" : "Offline"} ·{" "}
                      {m.profile.region} {m.profile.spec}{" "}
                      {m.profile.max && "+" + m.profile.max} · {jobs.length}{" "}
                      completed · {money(sum(jobs, (x) => x.data.pay))} earned ·
                      ★{" "}
                      {ratings.length
                        ? (
                            sum(ratings, (x) => x.data.rating) / ratings.length
                          ).toFixed(1)
                        : "—"}
                    </p>
                  )}
                  {m.role === "customer" && (
                    <details>
                      <summary>Issue store credit</summary>
                      <Form
                        inline
                        button="Issue credit"
                        submit={(v: Row) =>
                          confirm("Add credit to " + m.email + "?") &&
                          act("credit", {
                            member: m.id,
                            amount: cents(v.amount),
                            reason: v.reason,
                          })
                        }
                      >
                        <Amount name="amount" label="USD" />
                        <Field name="reason" label="Reason" />
                      </Form>
                    </details>
                  )}
                  {m.role !== "owner" && (
                    <div className="row">
                      {m.role === "customer" && (
                        <button
                          onClick={() =>
                            confirm("Promote " + m.email + "?") &&
                            act("member", { member: m.id, promote: true })
                          }
                        >
                          Make booster
                        </button>
                      )}
                      <button
                        onClick={() =>
                          confirm("Change access for " + m.email + "?") &&
                          act("member", { member: m.id })
                        }
                      >
                        {m.enabled ? "Suspend" : "Reactivate"}
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </section>
        )}
        {admin && page === "Pricing" && pricing()}
        {admin && page === "Reports" && reports()}
        {page === "Payouts" && !customer && (
          <section>
            <h2>Withdrawal ledger</h2>
            {worker && (
              <>
                <Stats
                  items={{
                    Available: money(state.balance),
                    Pending: money(
                      sum(payouts, (x) =>
                        x.status === "Pending" ? x.amount : 0,
                      ),
                    ),
                    Paid: money(
                      sum(payouts, (x) => (x.status === "Paid" ? x.amount : 0)),
                    ),
                  }}
                />
                <Form
                  inline
                  button="Request payout"
                  submit={(v: Row) =>
                    act("withdraw", { ...v, amount: cents(v.amount) })
                  }
                >
                  <Amount name="amount" label="Amount USD" />
                  <Field name="destination" label="Test destination" />
                </Form>
              </>
            )}
            {!payouts.length && <p>No withdrawals yet.</p>}
            {payouts.map((p) => (
              <article key={p.id} className="run">
                <div className="between">
                  <b>
                    #{p.id} {admin && name(p.worker)} · {money(p.amount)}
                  </b>
                  <Tag s={p.status} />
                </div>
                <p>
                  {date(p.stamp)} · {p.destination} · {p.ref}
                </p>
                {admin && p.status === "Pending" && (
                  <Form
                    inline
                    button="Confirm"
                    submit={(v: Row) =>
                      confirm("Record this result?") &&
                      act("payout", {
                        payout: p.id,
                        ref: v.ref,
                        reject: v.status === "Reject",
                      })
                    }
                  >
                    <select name="status">
                      <option>Mark paid</option>
                      <option>Reject</option>
                    </select>
                    <Field name="ref" label="Transfer reference or reason" />
                  </Form>
                )}
              </article>
            ))}
          </section>
        )}
        {["Notifications", "Activity"].includes(page) && (
          <section>
            <button onClick={() => act("seen")}>Mark all read</button>
            {state.events.map((e: Row) => (
              <article className="run" key={e.id}>
                <small>
                  {date(e.stamp)} {admin && " · " + name(e.actor)}
                </small>
                <button onClick={() => e.oid && open(e.oid)}>
                  {!e.seen && "● "}
                  {e.oid && "#" + e.oid + " · "}
                  {e.body}
                </button>
              </article>
            ))}
          </section>
        )}
        {page === "Support" && !worker && (
          <section>
            <h2>Support tickets</h2>
            {customer && (
              <Form button="Open ticket" submit={(v: Row) => act("ticket", v)}>
                <textarea
                  required
                  name="body"
                  placeholder="Include an order number if relevant. No passwords."
                />
              </Form>
            )}
            {!state.tickets.length && <p>No tickets yet.</p>}
            {state.tickets.map((t: Row) => (
              <article className="run" key={t.id}>
                <small>
                  #{t.id} · {date(t.stamp)} {admin && name(t.buyer)}
                </small>
                <b>{t.body}</b>
                {t.answer ? (
                  <p>{t.answer}</p>
                ) : admin ? (
                  <Form
                    button="Answer & close"
                    submit={(v: Row) => act("answer", { ...v, ticket: t.id })}
                  >
                    <textarea required name="answer" />
                  </Form>
                ) : (
                  <Tag s="Pending" />
                )}
              </article>
            ))}
          </section>
        )}
        {page === "Profile" && (
          <section>
            <h2>{u.name}</h2>
            <p>{u.email}</p>
            {admin ? (
              <>
                <h2>
                  <ShieldCheck /> Two-factor authentication
                </h2>
                {u.otp ? (
                  <p>Enabled</p>
                ) : secret ? (
                  <Form
                    button="Enable"
                    submit={(v: Row) => act("otpEnable", v)}
                  >
                    <p>
                      Enter this secret in your authenticator app · {secret}
                    </p>
                    <Field name="code" label="6-digit code" />
                  </Form>
                ) : (
                  <button
                    onClick={() => act("otpSetup", {}, (v) => setup(v.secret))}
                  >
                    Set up authenticator
                  </button>
                )}
              </>
            ) : (
              <Form
                button="Save profile"
                submit={(v: Row) =>
                  act("profile", { ...v, max: +v.max }).then(() => false)
                }
              >
                {worker ? (
                  <>
                    <Field
                      name="region"
                      label="Region"
                      value={u.profile.region}
                    />
                    <Field
                      name="spec"
                      label="Class & role"
                      value={u.profile.spec}
                    />
                    <Field
                      name="max"
                      type="number"
                      label="Maximum key"
                      value={u.profile.max}
                    />
                    <label>
                      <input
                        name="online"
                        type="checkbox"
                        defaultChecked={u.profile.online}
                      />{" "}
                      Available for work
                    </label>
                  </>
                ) : (
                  <Field
                    name="characters"
                    label="Characters (comma separated)"
                    value={u.profile.characters}
                  />
                )}
              </Form>
            )}
          </section>
        )}
      </main>
    </div>,
  );
}

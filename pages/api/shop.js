import {
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { TOTP, Secret } from "otpauth";
import { transaction, local, demo } from "../../lib/db.mjs";
import { perform, catalog } from "../../lib/business.mjs";
import { ensure, str } from "../../lib/quote.mjs";
export const config = { api: { bodyParser: { sizeLimit: "5mb" } } };
const token = () => randomBytes(32).toString("hex");
const hash = (x) => createHash("sha256").update(x).digest("hex");
const attempts = new Map();
const discord = !!(process.env.DISCORD_ID && process.env.DISCORD_SECRET);
function validate(secret, code) {
  ensure(
    typeof code === "string" &&
      new TOTP({ secret: Secret.fromBase32(secret) }).validate({
        token: code,
        window: 1,
      }) !== null,
    "Enter a valid authenticator code",
  );
}
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const origin = process.env.APP_URL || "http://127.0.0.1:3000";
  const cookie = (name, value, age) =>
    name +
    "=" +
    value +
    "; HttpOnly; Path=/; SameSite=Lax; Max-Age=" +
    age +
    (origin.startsWith("https:") ? "; Secure" : "");
  const sid = hash(req.cookies.session || "");
  const b = req.method === "GET" ? { action: req.query.action } : req.body;
  try {
    ensure(req.headers.host === new URL(origin).host, "Open " + origin);
    if (req.method !== "GET")
      ensure(
        req.method === "POST" &&
          req.headers.origin === origin &&
          req.headers["content-type"]?.startsWith("application/json"),
        "Invalid origin",
      );
    else ensure(["catalog", "discord", "callback", "file"].includes(b.action));
    const action = b.action;
    let oauth;
    if (["login", "register", "callback", "otpEnable"].includes(action)) {
      const key = req.socket.remoteAddress;
      const recent = (attempts.get(key) || []).filter(
        (t) => Date.now() - t < 60000,
      );
      ensure(recent.length < 25, "Too many attempts. Wait one minute.");
      recent.push(Date.now());
      attempts.set(key, recent);
    }
    if (action === "discord" || action === "callback") {
      ensure(discord, "Discord credentials are missing");
      const redirect_uri = origin + "/api/shop?action=callback";
      if (action === "discord") {
        const state = (req.query.checkout === "1" ? "checkout-" : "") + token();
        res.setHeader("Set-Cookie", cookie("oauth", state, 600));
        return res.redirect(
          "https://discord.com/oauth2/authorize?" +
            new URLSearchParams({
              client_id: process.env.DISCORD_ID,
              redirect_uri,
              state,
              scope: "identify email",
              response_type: "code",
            }),
        );
      }
      ensure(
        req.cookies.oauth && req.query.state === req.cookies.oauth,
        "Invalid login state",
      );
      const r = await fetch("https://discord.com/api/oauth2/token", {
        method: "POST",
        body: new URLSearchParams({
          client_id: process.env.DISCORD_ID,
          client_secret: process.env.DISCORD_SECRET,
          grant_type: "authorization_code",
          code: req.query.code,
          redirect_uri,
        }),
      });
      ensure(r.ok, "Discord login failed");
      const access = await r.json();
      oauth = await (
        await fetch("https://discord.com/api/v10/users/@me", {
          headers: { Authorization: "Bearer " + access.access_token },
        })
      ).json();
      ensure(
        oauth.id && oauth.verified && oauth.email,
        "Verify Discord email first",
      );
    }
    const out = await transaction(async (q) => {
      if (action === "catalog") {
        const data = await catalog(q);
        const [session] = req.cookies.session
          ? await q(
              "select m.role from members m join sessions s on s.member=m.id where s.token=$1 and s.expires>$2 and m.enabled",
              sid,
              Date.now(),
            )
          : [];
        return { ...data, customer: session?.role === "customer" };
      }
      if (action === "logout") {
        await q("delete from sessions where token=$1", sid);
        return { logout: true };
      }
      if (["login", "register", "callback"].includes(action)) {
        const email = str(oauth?.email || b.email, 180).toLowerCase();
        ensure(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), "Invalid email");
        let [member] = await q(
          "select * from members where " +
            (oauth ? "discord" : "email") +
            "=$1",
          oauth?.id || email,
        );
        if (oauth && !member) {
          ensure(
            !(await q("select id from members where email=$1", email)).length,
            "Existing account. Use email login.",
          );
          [member] = await q(
            "insert into members(email,discord,name) values($1,$2,$3) returning *",
            email,
            oauth.id,
            oauth.username,
          );
        } else if (!oauth) {
          const password = str(b.password, 160);
          if (action === "register") {
            ensure(
              !member && password.length >= 10,
              "Email in use or password shorter than 10 characters",
            );
            const salt = token();
            [member] = await q(
              "insert into members(email,pass,name) values($1,$2,$3) returning *",
              email,
              salt + ":" + scryptSync(password, salt, 64).toString("hex"),
              str(b.name, 50),
            );
          } else {
            const [salt, key] = (member?.pass || "missing:").split(":");
            const test = scryptSync(password, salt, 64);
            ensure(
              key && timingSafeEqual(test, Buffer.from(key, "hex")),
              "Incorrect email or password",
            );
          }
        }
        ensure(member.enabled, "Account suspended");
        if (member.otp) validate(member.otp, b.code);
        const session = token();
        await q(
          "delete from sessions where expires<$1 or token=$2",
          Date.now(),
          sid,
        );
        await q(
          "insert into sessions values($1,$2,$3)",
          hash(session),
          member.id,
          Date.now() + 43200000,
        );
        return { session, role: member.role };
      }
      const [u] = await q(
        "select m.* from members m join sessions s on s.member=m.id where s.token=$1 and s.expires>$2 and m.enabled",
        sid,
        Date.now(),
      );
      if (!u && action === "state") return { local, discord };
      ensure(u, "Sign in first");
      if (action === "file") {
        const [f] = await q(
          "select f.mime,f.content from files f join orders o on o.id=f.oid where f.id=$1 and f.pending_by is null and ($2 or (o.worker=$3 and not exists(select 1 from messages where attachment=f.id)) or (o.buyer=$3 and not f.private))",
          Number(req.query.id),
          u.role === "owner",
          u.id,
        );
        ensure(f, "Image unavailable");
        return f;
      }
      if (action === "otpSetup" || action === "otpEnable") {
        ensure(u.role === "owner" && !u.otp);
        if (action === "otpSetup") {
          const secret = new Secret().base32;
          await q("update members set pending=$1 where id=$2", secret, u.id);
          return { secret };
        }
        ensure(u.pending);
        validate(u.pending, b.code);
        await q(
          "update members set otp=pending,pending=null where id=$1",
          u.id,
        );
        await q(
          "delete from sessions where member=$1 and token!=$2",
          u.id,
          sid,
        );
        return {};
      }
      const result = await perform(q, u, b, demo);
      if (action === "state")
        Object.assign(result, {
          local,
          demo,
          user: {
            id: u.id,
            name: u.name,
            role: u.role,
            email: u.email,
            profile: u.profile,
            otp: !!u.otp,
          },
        });
      return result;
    }, !["state", "file", "catalog", "quote"].includes(action));
    if (
      process.env.DISCORD_WEBHOOK &&
      [
        "create",
        "pay",
        "assign",
        "dispute",
        "withdraw",
        "complete",
        "ticket",
      ].includes(action)
    ) {
      const url = process.env.DISCORD_WEBHOOK;
      if (url.startsWith("https://discord.com/api/webhooks/")) {
        await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            content: "Fast Order · " + action + (out.id ? " #" + out.id : ""),
            allowed_mentions: { parse: [] },
          }),
          signal: AbortSignal.timeout(2000),
        }).catch(() => console.warn("Discord notification failed"));
      }
    }
    if (out.session) {
      res.setHeader("Set-Cookie", [
        cookie("session", out.session, 43200),
        cookie("oauth", "", 0),
      ]);
      if (oauth)
        return res.redirect(
          out.role === "customer"
            ? req.cookies.oauth.startsWith("checkout-")
              ? "/dashboard?checkout=1"
              : "/dashboard"
            : "/dashboard",
        );
      delete out.session;
    }
    if (out.logout) res.setHeader("Set-Cookie", cookie("session", "", 0));
    if (action === "file") {
      res.setHeader("Content-Type", out.mime);
      return res.send(Buffer.from(out.content));
    }
    return res.json(out);
  } catch (e) {
    if (e.code || e instanceof TypeError) console.error(e.code || e.message);
    res.status(400).json({
      error:
        e.code === "23505"
          ? "Duplicate entry or payment reference"
          : e.code || e instanceof TypeError
            ? "Request failed. Check the submitted details."
            : e.message,
    });
  }
}

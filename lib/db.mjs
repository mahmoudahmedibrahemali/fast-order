import { PGlite } from "@electric-sql/pglite";
import { Pool } from "pg";
import { randomBytes, scryptSync } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
export const local = !process.env.DATABASE_URL;
export const guestDemo = process.env.GUEST_CHECKOUT_DEMO === "1";
const hostedDemo = guestDemo && local && process.env.VERCEL === "1";
export const demo =
  local &&
  process.env.DEMO_AUTO_PAY !== "0" &&
  /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(
    process.env.APP_URL || "http://127.0.0.1:3000",
  );
export const folder = resolve(process.env.DATA_DIR || (hostedDemo ? resolve(tmpdir(), "fast-order-demo") : ".data"));
const schema = `
create table if not exists members(
 id serial primary key, email text unique not null, pass text, discord text unique,
 role text not null default 'customer', name text not null, enabled boolean default true,
 profile jsonb default '{}', otp text, pending text);
create table if not exists sessions(token text primary key, member int references members, expires bigint);
create table if not exists services(id serial primary key, title text unique, sale int, pay int, level int unique, active boolean default true);
create table if not exists orders(id serial primary key, buyer int references members, worker int references members,
 status text not null, data jsonb not null, created bigint, updated bigint, payment text unique, request text unique);
create table if not exists messages(id serial primary key, oid int references orders, sender int references members,
 body text, private boolean, seen int[] default '{}', stamp bigint);
create table if not exists files(id serial primary key, oid int references orders, mime text, content bytea);
alter table messages add column if not exists attachment int;
alter table files add column if not exists private boolean default false;
alter table files add column if not exists pending_by int references members;
alter table files add column if not exists expires bigint;
create table if not exists tickets(id serial primary key,buyer int references members,body text,answer text,stamp bigint);
create table if not exists credits(id serial primary key,buyer int references members,amount int,reason text,stamp bigint);
create table if not exists payouts(id serial primary key, worker int references members, amount int, destination text, status text, ref text, stamp bigint);
create table if not exists events(id serial primary key, member int, actor int, oid int, body text, stamp bigint, seen boolean default false);
create table if not exists coupons(code text primary key, percent int, expires bigint);
create table if not exists settings(id int primary key, data jsonb);
insert into settings values(1,'{"timer":10,"named":10,"loot3":10,"loot4":20,"discount":25,"minimum":4,"us":0}') on conflict do nothing;
`;
async function connect() {
  let db;
  if (local) {
    mkdirSync(folder, { recursive: true });
    db = new PGlite(
      process.env.TEST_MEMORY === "1" || hostedDemo
        ? "memory://"
        : resolve(folder, "postgres"),
    );
    await db.exec(schema);
  } else {
    db = new Pool({ connectionString: process.env.DATABASE_URL });
    await db.query(schema);
  }
  const rates = [
    29, 34, 39, 44, 49, 56, 63, 70, 76, 86, 97, 110, 125, 142, 162, 185,
  ];
  for (const [i, n] of rates.entries())
    await db.query(
      "insert into services(title,sale,pay,level) values($1,$2,$3,$4) on conflict do nothing",
      ["Mythic+ +" + (i + 7), n * 100, n * 55, i + 7],
    );
  if (local && !hostedDemo) {
    const path = resolve(folder, "accounts.json");
    if (!existsSync(path))
      writeFileSync(
        path,
        JSON.stringify(
          ["owner", "booster", "customer"].map((role) => ({
            role,
            email: role + "@demo.test",
            password: randomBytes(12).toString("base64url"),
          })),
          null,
          2,
        ),
        { flag: "wx", mode: 0o600 },
      );
    for (const u of JSON.parse(readFileSync(path, "utf8"))) {
      const salt = randomBytes(16).toString("hex");
      const pass =
        salt + ":" + scryptSync(u.password, salt, 64).toString("hex");
      await db.query(
        "insert into members(email,pass,role,name) values($1,$2,$3,$4) on conflict do nothing",
        [u.email, pass, u.role, "Demo " + u.role],
      );
    }
  }
  if (demo) {
    const now = Date.now();
    await db.query(
      `with converted as (
 update orders set status='Paid',payment='TEST-'||id||'-'||$1::bigint,updated=$1,
 data=data || jsonb_build_object('paidAt',$1::bigint,'simulated',true,'fee',0)
 where status='Pending payment' and payment is null and worker is null returning id,buyer
 )
 insert into events(member,actor,oid,body,stamp,seen)
 select m.id,null,c.id,'Test payment confirmed', $1,false from converted c join members m on m.id=c.buyer or m.role='owner'`,
      [now],
    );
  }
  return db;
}
export async function transaction(fn, write = false) {
  const db = await (globalThis.fastOrderDB ??= connect());
  const run = async (c) => {
    const q = async (sql, ...args) => (await c.query(sql, args)).rows;
    if (write) await q("lock table orders in share row exclusive mode");
    return fn(q);
  };
  if (local) return db.transaction(run);
  const c = await db.connect();
  try {
    await c.query("begin");
    const result = await run(c);
    await c.query("commit");
    return result;
  } catch (e) {
    await c.query("rollback");
    throw e;
  } finally {
    c.release();
  }
}

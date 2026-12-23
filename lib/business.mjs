import { ensure, str, integer, quote } from "./quote.mjs";
export async function catalog(q, owner = false) {
  const services = await q(
    "select " +
      (owner ? "*" : "id,title,sale,level,active") +
      " from services order by level,id",
  );
  const rules = (await q("select data from settings"))[0].data;
  return { services, rules };
}
export async function wallet(q, id) {
  const [a] = await q(
    "select coalesce(sum((data->>'pay')::int),0)::int earned from orders where worker=$1 and status='Completed'",
    id,
  );
  const [b] = await q(
    "select coalesce(sum(amount),0)::int reserved from payouts where worker=$1 and status!='Rejected'",
    id,
  );
  return a.earned - b.reserved;
}
const terminal = ["Completed", "Refunded", "Cancelled"];
// Legacy "character" may contain the account display name. Never expose it to boosters.
export function boosterOrder({ id, status, created, updated, data }) {
  const {
    region,
    faction,
    battleTag,
    gameCharacter,
    pay,
    delivery,
    previousDeliveries,
    runs,
  } = data;
  return {
    id,
    status,
    created,
    updated,
    data: {
      region,
      faction,
      battleTag,
      gameCharacter,
      pay,
      delivery,
      previousDeliveries,
      runs: runs.map(
        ({
          title,
          options,
          dungeon,
          timed,
          status,
          proof,
          result,
          actual,
        }) => ({
          title,
          options,
          dungeon,
          timed,
          status,
          proof,
          result,
          actual,
        }),
      ),
    },
  };
}
export async function perform(q, u, b, demo = false) {
  const admin = u.role === "owner",
    worker = u.role === "booster",
    customer = u.role === "customer";
  const now = Date.now(),
    id = u.id,
    action = b.action;
  const check = (ok) =>
    ensure(ok, "Action unavailable for your role or order state");
  const [owner] = await q(
    "select id from members where role='owner' order by id limit 1",
  );
  const log = async (body, oid = null, targets = []) => {
    for (const target of new Set([owner?.id, ...targets].filter(Boolean)))
      await q(
        "insert into events(member,actor,oid,body,stamp,seen) values($1,$2,$3,$4,$5,$6)",
        target,
        id,
        oid,
        body,
        now,
        target === id,
      );
  };
  async function creditBalance() {
    return (
      await q(
        "select coalesce(sum(amount),0)::int balance from credits where buyer=$1",
        id,
      )
    )[0].balance;
  }
  if (action === "credit") {
    check(admin);
    const [m] = await q(
      "select id from members where id=$1 and role='customer'",
      b.member,
    );
    check(m);
    const amount = integer(b.amount, 1, 100000);
    await q(
      "insert into credits(buyer,amount,reason,stamp) values($1,$2,$3,$4)",
      m.id,
      amount,
      str(b.reason),
      now,
    );
    await log("Credit issued · " + amount + " cents · " + str(b.reason), null, [
      m.id,
    ]);
    return {};
  }
  if (action === "ticket") {
    check(customer);
    await q(
      "insert into tickets(buyer,body,stamp) values($1,$2,$3)",
      id,
      str(b.body, 1500),
      now,
    );
    await log("New support ticket", null, [id]);
    return {};
  }
  if (action === "answer") {
    check(admin);
    const [ticket] = await q(
      "update tickets set answer=$1 where id=$2 and answer is null returning buyer",
      str(b.answer, 1500),
      b.ticket,
    );
    check(ticket);
    await log("Ticket #" + b.ticket + " answered", null, [ticket.buyer]);
    return {};
  }
  if (action === "state") {
    const orders = await q(
      "select * from orders " +
        (admin ? "" : worker ? "where worker=$1" : "where buyer=$1") +
        " order by id desc",
      ...(admin ? [] : [id]),
    );
    for (const o of orders) {
      if (!admin) {
        delete o.request;
        delete o.data.fee;
        delete o.data.refund;
      }
      if (customer) delete o.data.pay;
    }
    const members = admin
      ? await q(
          "select id,name,email,role,enabled,profile from members order by id",
        )
      : [];
    const payouts = customer
      ? []
      : await q(
          "select * from payouts " +
            (admin ? "" : "where worker=$1") +
            " order by id desc",
          ...(admin ? [] : [id]),
        );
    const events = await q(
      "select * from events where member=$1 order by id desc limit 150",
      id,
    );
    const messages = await q(
      "select m.*,u.name,u.role from messages m join members u on u.id=m.sender where oid=any($1::int[]) and (not private or $2) order by m.id",
      orders.map((o) => o.id),
      !customer,
    );
    return {
      orders: worker ? orders.map(boosterOrder) : orders,
      available: worker
        ? (
            await q(
              "select id,created,data from orders where status='Paid' and payment is not null and worker is null order by id desc",
            )
          ).map(({ id, created, data }) => ({
            id,
            created,
            region: data.region,
            faction: data.faction,
            pay: data.pay,
            runs: data.runs.map(({ title, options, dungeon }) => ({
              title,
              options,
              dungeon,
            })),
          }))
        : [],
      members,
      payouts,
      credits: customer ? await creditBalance() : 0,
      tickets: worker
        ? []
        : await q(
            "select * from tickets " +
              (admin ? "" : "where buyer=$1") +
              " order by id desc",
            ...(admin ? [] : [id]),
          ),
      events: worker
        ? events.map(({ id, oid, body, stamp, seen }) => ({
            id,
            oid,
            body,
            stamp,
            seen,
          }))
        : events,
      messages: worker
        ? messages.map((m) => ({
            id: m.id,
            oid: m.oid,
            role: m.role,
            body: m.body,
            stamp: m.stamp,
            private: m.private,
            name: m.role === "customer" ? "Customer" : m.name,
            mine: m.sender === id,
            read: m.seen.includes(id),
            readByOther: m.seen.length > 1,
          }))
        : messages,
      ...(worker ? {} : await catalog(q, admin)),
      coupons: admin ? await q("select * from coupons") : [],
      balance: worker ? await wallet(q, id) : 0,
    };
  }
  if (action === "seen") {
    await q("update events set seen=true where member=$1", id);
    return {};
  }
  if (action === "profile") {
    const profile = worker
      ? {
          region: str(b.region),
          spec: str(b.spec),
          max: integer(b.max, 1, 100),
          online: !!b.online,
        }
      : { characters: str(b.characters, 500) };
    await q(
      "update members set profile=$1 where id=$2",
      JSON.stringify(profile),
      id,
    );
    return {};
  }
  if (action === "member") {
    check(admin);
    const [target] = await q(
      "select * from members where id=$1 and role!='owner'",
      b.member,
    );
    check(target);
    if (b.promote) {
      check(
        target.role === "customer" &&
          !(await q("select id from orders where buyer=$1 limit 1", target.id))
            .length,
      );
      await q("update members set role='booster' where id=$1", target.id);
    } else
      await q("update members set enabled=not enabled where id=$1", target.id);
    await q("delete from sessions where member=$1", target.id);
    await log(
      (b.promote
        ? "Promoted to booster"
        : target.enabled
          ? "Suspended"
          : "Reactivated") +
        " · " +
        target.name,
      null,
      [target.id],
    );
    return {};
  }
  if (action === "service") {
    check(admin);
    const sale = integer(b.sale, 1),
      pay = integer(b.pay, 1, sale);
    if (b.service)
      await q(
        "update services set sale=$1,pay=$2,active=$3 where id=$4",
        sale,
        pay,
        !!b.active,
        b.service,
      );
    else
      await q(
        "insert into services(title,sale,pay) values($1,$2,$3)",
        str(b.title),
        sale,
        pay,
      );
    await log(
      "Service " +
        (b.service || b.title) +
        " · sale " +
        sale +
        " / pay " +
        pay +
        " cents",
    );
    return {};
  }
  if (action === "rules") {
    check(admin);
    const { rules } = await catalog(q);
    for (const k in rules)
      rules[k] = integer(b[k], k === "minimum" ? 1 : 0, 99);
    await q("update settings set data=$1", JSON.stringify(rules));
    await log("Pricing rules updated");
    return {};
  }
  if (action === "coupon") {
    check(admin);
    const code = str(b.code, 24).toUpperCase();
    if (b.remove) await q("delete from coupons where code=$1", code);
    else
      await q(
        "insert into coupons values($1,$2,$3) on conflict(code) do update set percent=$2,expires=$3",
        code,
        integer(b.percent, 1, 90),
        now + 86400000 * integer(b.days, 1, 365),
      );
    await log("Coupon updated · " + code);
    return {};
  }
  if (["quote", "create"].includes(action)) {
    check(customer);
    const { services, rules } = await catalog(q, true);
    const code = b.code ? str(b.code, 24).toUpperCase() : "";
    const [coupon] = code
      ? await q(
          "select percent from coupons where code=$1 and expires>$2",
          code,
          now,
        )
      : [];
    ensure(!code || coupon, "Coupon invalid or expired");
    const data = quote(b.groups, services, rules, b.region, coupon?.percent);
    data.credit = b.credit ? Math.min(await creditBalance(), data.total) : 0;
    data.total -= data.credit;
    if (action === "quote")
      return {
        credit: data.credit,
        total: data.total,
        subtotal: data.subtotal,
        items: data.items,
      };
    ensure(b.total === data.total, "Price changed. Review your order again.");
    Object.assign(data, {
      code,
      gameCharacter: b.gameCharacter?.trim()
        ? str(b.gameCharacter, 64)
        : undefined,
      email: u.guest && !b.email ? "" : str(b.email, 180).toLowerCase(),
      faction: b.faction,
      battleTag: str(b.battleTag, 64),
      fee: 0,
      service: "Self-play",
    });
    ensure(
      (u.guest && !data.email) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email),
      "Enter a valid email",
    );
    ensure(["Horde", "Alliance"].includes(data.faction), "Choose a faction");
    ensure(
      /^[^#\s]+#\d{4,}$/.test(data.battleTag),
      "Enter your BattleTag, for example Hero#1234",
    );
    const key = id + "-" + str(b.request);
    const [existing] = await q("select id from orders where request=$1", key);
    if (existing) return existing;
    const [o] = await q(
      "insert into orders(buyer,status,data,created,updated,request) values($1,'Pending payment',$2,$3,$3,$4) returning id",
      id,
      JSON.stringify(data),
      now,
      key,
    );
    if (data.credit) {
      await q(
        "insert into credits(buyer,amount,reason,stamp) values($1,$2,$3,$4)",
        id,
        -data.credit,
        "Order #" + o.id,
        now,
      );
      if (!data.total)
        await q(
          "update orders set status='Paid',payment=$1,data=$2 where id=$3",
          "credit-" + o.id,
          JSON.stringify({ ...data, paidAt: now }),
          o.id,
        );
    }
    if (demo && data.total) {
      await q(
        "update orders set status='Paid',payment=$1,data=$2 where id=$3",
        "TEST-" + o.id + "-" + now,
        JSON.stringify({ ...data, paidAt: now, simulated: true }),
        o.id,
      );
    }
    await log(demo ? "Test payment confirmed" : "Order submitted", o.id, [id]);
    return o;
  }
  if (action === "withdraw") {
    check(worker);
    const amount = integer(b.amount, 1);
    ensure(amount <= (await wallet(q, id)), "Insufficient available balance");
    await q(
      "insert into payouts(worker,amount,destination,status,stamp) values($1,$2,$3,'Pending',$4)",
      id,
      amount,
      str(b.destination),
      now,
    );
    await log("Withdrawal requested · " + u.name, null, [id]);
    return {};
  }
  if (action === "payout") {
    check(admin);
    const [p] = await q(
      "update payouts set status=$1,ref=$2 where id=$3 and status='Pending' returning worker",
      b.reject ? "Rejected" : "Paid",
      str(b.ref),
      b.payout,
    );
    check(p);
    await log(
      "Withdrawal #" + b.payout + (b.reject ? " rejected" : " paid"),
      null,
      [p.worker],
    );
    return {};
  }
  if (action === "claim") {
    check(worker);
    const [taken] = await q(
      "update orders set worker=$1,status='Assigned',updated=$2 where id=$3 and status='Paid' and payment is not null and worker is null returning buyer",
      id,
      now,
      b.id,
    );
    ensure(
      taken,
      "Order no longer available. Another booster may have claimed it.",
    );
    await log("Claimed by " + u.name, b.id, [taken.buyer, id]);
    return { id: b.id };
  }
  const [o] = await q("select * from orders where id=$1", b.id);
  check(
    o && (admin || (customer && o.buyer === id) || (worker && o.worker === id)),
  );
  const d = o.data,
    s = o.status,
    targets = [o.buyer, o.worker];
  const saveFile = async (hidden = false, pending = false) => {
    const match = /^data:image\/(png|jpeg|webp);base64,([a-zA-Z0-9+/=]+)$/.exec(
      b.file,
    );
    ensure(match, "Choose a PNG, JPEG or WebP screenshot");
    const bytes = Buffer.from(match[2], "base64");
    ensure(
      bytes.length <= 3000000 && bytes.length > 10,
      "Image must be under 3 MB",
    );
    const prefix = bytes.toString("hex", 0, 12);
    ensure(
      match[1] === "png"
        ? prefix.startsWith("89504e470d0a1a0a")
        : match[1] === "jpeg"
          ? prefix.startsWith("ffd8ff")
          : prefix.startsWith("52494646") && prefix.endsWith("57454250"),
      "Image format mismatch",
    );
    const [file] = await q(
      "insert into files(oid,mime,content,private,pending_by,expires) values($1,$2,$3,$4,$5,$6) returning id",
      o.id,
      "image/" + match[1],
      bytes,
      hidden,
      pending ? id : null,
      pending ? now + 3600000 : null,
    );
    return file.id;
  };
  if (action === "read") {
    await q(
      "update messages set seen=array_append(seen,$1) where oid=$2 and not ($1=any(seen)) and (not private or $3)",
      id,
      o.id,
      !customer,
    );
    return {};
  }
  if (action === "chat") {
    check(!b.private || !customer);
    ensure(
      Object.keys(b).every((k) =>
        ["id", "action", "body", "private"].includes(k),
      ),
      "Chat accepts text and emoji only",
    );
    const body = str(b.body, 1500);
    ensure(
      !/(?:https?:\/\/|www\.|data:\S+;base64,)/i.test(body),
      "Chat accepts text and emoji only",
    );
    await q(
      "insert into messages(oid,sender,body,private,seen,stamp) values($1,$2,$3,$4,array[$2::int],$5)",
      o.id,
      id,
      body,
      !!b.private,
      now,
    );
    await log(
      b.private ? "Staff note" : "New message",
      o.id,
      b.private ? [o.worker] : targets,
    );
    return {};
  }
  let label;
  switch (action) {
    case "pay":
      check(admin && s === "Pending payment");
      o.payment = str(b.ref);
      ensure(!o.payment.startsWith("credit-"), "Reserved payment prefix");
      d.fee = integer(b.fee, 0, d.total);
      d.paidAt = now;
      o.status = "Paid";
      break;
    case "assign": {
      check(
        admin &&
          ["Paid", "Assigned", "In progress", "Waiting for customer"].includes(
            s,
          ),
      );
      ensure(
        (b.previousWorker ?? null) === o.worker,
        "Assignment changed. Review the current booster before reassigning.",
      );
      const [m] = await q(
        "select * from members where id=$1 and enabled and role='booster'",
        b.worker,
      );
      check(m);
      ensure(
        !d.delivery &&
          !d.previousDeliveries?.length &&
          !d.runs.some((r) => r.proof),
        "Reassignment blocked after proof to preserve earnings",
      );
      o.worker = m.id;
      targets.push(m.id);
      o.status = "Assigned";
      label = "Assigned to " + m.name;
      break;
    }
    case "start":
      check(worker && ["Assigned", "Waiting for customer"].includes(s));
      o.status = "In progress";
      break;
    case "wait":
      check(worker && s === "In progress");
      o.status = "Waiting for customer";
      break;
    case "stageProof": {
      check(worker && s === "In progress");
      await q(
        "delete from files where pending_by is not null and expires<$1",
        now,
      );
      return { file: await saveFile(false, true) };
    }
    case "deliver": {
      check(worker && s === "In progress" && !d.delivery);
      ensure(
        Array.isArray(b.photos) &&
          b.photos.length > 0 &&
          b.photos.length <= 99 &&
          new Set(b.photos).size === b.photos.length &&
          b.photos.every((x) => Number.isSafeInteger(x) && x > 0),
        "Select 1–99 screenshots",
      );
      const timed = d.runs.some((r) => r.timed);
      ensure(
        timed
          ? b.result === "Timed"
          : ["Delivered", "Timed", "Untimed"].includes(b.result),
        "Confirm timed objectives were met",
      );
      // Publish all screenshots and change order state in the same transaction.
      const files = await q(
        "update files set pending_by=null, expires=null where oid=$1 and pending_by=$2 and expires>$3 and id=any($4::int[]) returning id",
        o.id,
        id,
        now,
        b.photos,
      );
      ensure(
        files.length === b.photos.length,
        "Incomplete upload. Retry delivery.",
      );
      d.delivery = { photos: b.photos, result: b.result, stamp: now };
      for (const r of d.runs) r.status = "Done";
      o.status = "Review";
      label = "Order delivered for review";
      break;
    }
    case "complete":
      check((customer || admin) && s === "Review");
      o.status = "Completed";
      d.completedAt = now;
      break;
    case "dispute":
      check(
        customer && !!o.payment && !terminal.includes(s) && s !== "Disputed",
      );
      d.reason = str(b.reason, 600);
      d.previous = s;
      o.status = "Disputed";
      break;
    case "resolve":
      check(admin && s === "Disputed");
      d.resolution = str(b.reason, 600);
      o.status = d.previous;
      break;
    case "redo": {
      check(
        admin &&
          (s === "Review" || (s === "Disputed" && d.previous === "Review")) &&
          o.worker,
      );
      const previous = d.delivery ?? {
        photos: d.runs.filter((r) => r.proof).map((r) => r.proof),
        result: "Previous delivery",
      };
      (d.previousDeliveries ??= []).push(previous);
      delete d.delivery;
      for (const r of d.runs) {
        if (!d.delivery && !previous.stamp) delete r.proof;
        r.status = "Waiting";
      }
      o.status = "In progress";
      label = "Order resubmission requested";
      break;
    }
    case "refund":
      check(admin && o.payment && !terminal.includes(s));
      d.refund = str(b.ref);
      if (d.credit)
        await q(
          "insert into credits(buyer,amount,reason,stamp) values($1,$2,$3,$4)",
          o.buyer,
          d.credit,
          "Refund #" + o.id,
          now,
        );
      o.status = "Refunded";
      break;
    case "cancel":
      check(
        (admin || customer) &&
          (s === "Pending payment" ||
            (demo && d.simulated && s === "Paid" && !o.worker)),
      );
      if (d.credit)
        await q(
          "insert into credits(buyer,amount,reason,stamp) values($1,$2,$3,$4)",
          o.buyer,
          d.credit,
          "Cancel #" + o.id,
          now,
        );
      if (d.simulated) o.payment = null;
      o.status = "Cancelled";
      break;
    case "rate":
      check(customer && s === "Completed" && !d.rating);
      d.rating = integer(b.rating, 1, 5);
      d.comment = str(b.comment, 500);
      label = "Review received";
      break;
    case "schedule":
      check(admin && !terminal.includes(s));
      d.schedule = str(b.schedule, 160);
      label = "Schedule updated";
      break;
    default:
      check(false);
  }
  await q(
    "update orders set status=$1,data=$2,worker=$3,payment=$4,updated=$5 where id=$6",
    o.status,
    JSON.stringify(d),
    o.worker,
    o.payment,
    now,
    o.id,
  );
  await log(label || o.status, o.id, targets);
  return { id: o.id };
}

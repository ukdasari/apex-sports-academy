// Apex Sports Academy: Stripe payments (one Supabase Edge Function)
//
//  POST {action:"checkout", ref, email, back}  -> {url}   Stripe Checkout for a booking / sign-up
//  POST {action:"portal", back} + member token -> {url}   Stripe page to manage cards & subscriptions
//  POST {action:"cancel", ref} + member token  -> cancels per the policy below, refunds if paid
//  POST {action:"refund", payment_id, amount?} + staff token -> full or partial refund
//  POST from Stripe (Stripe-Signature header)  -> marks things paid, records receipts
//
// Cancellation policy (members): court bookings and drop-ins 12 h before, events 48 h before,
// camps 7 days before, leagues before the start date: full refund to the card (or back to
// class / account credit). Memberships and coaching stop at the end of the paid period.
//
// Secrets (Supabase → Edge Functions → Secrets):
//   STRIPE_SECRET_KEY      sk_test_... (test mode) or sk_live_... (real payments)
//   STRIPE_WEBHOOK_SECRET  whsec_...  from the Stripe webhook endpoint
//   SITE_URLS              comma-separated sites allowed to start payments, e.g.
//                          https://txprosper-projectshowcase.com,https://apex-sports-academy.pages.dev
// Deploy with "Verify JWT" turned OFF (Stripe can't send a Supabase token; this function checks members itself).

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SB_ANON = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const STRIPE_KEY = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const WH_SECRET = Deno.env.get("STRIPE_WEBHOOK_SECRET") ?? "";
const SITES = (Deno.env.get("SITE_URLS") ?? "https://txprosper-projectshowcase.com,https://apex-sports-academy.pages.dev")
  .split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);

// Every table that can be paid for, how it's billed, and what "paid" changes its status to
const TABLES: Record<string, { sub: boolean; paidStatus?: string; label: (r: any) => string }> = {
  bookings:           { sub: false, paidStatus: "confirmed", label: (r) => `${r.sport} court booking` },
  camp_registrations: { sub: false, paidStatus: "confirmed", label: (r) => `Camp registration: ${r.camper_name}` },
  event_entries:      { sub: false, paidStatus: "confirmed", label: (r) => `Event entry: ${r.category}` },
  stringing_orders:   { sub: false, label: (r) => `${r.service} racquet stringing` },
  memberships:        { sub: true, paidStatus: "active", label: (r) => `${r.plan_id} membership (${r.billing})` },
  enrollments:        { sub: true, paidStatus: "active", label: (r) => `Coaching: ${r.player_name}` },
  dropins:            { sub: false, paidStatus: "confirmed", label: (r) => `Drop-in class: ${r.player_name}` },
  pack_purchases:     { sub: false, paidStatus: "active", label: (r) => `${r.credits}-class pack` },
  gift_cards:         { sub: false, label: (r) => `Gift card for ${r.recipient_name}` },
  league_entries:     { sub: false, paidStatus: "confirmed", label: () => `League entry` },
};
const NO_CREDIT = new Set(["gift_cards"]);   // gift cards can't be bought with gift-card credit

const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && SITES.includes(origin) ? origin : SITES[0] ?? "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const json = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...cors(origin) } });

// ---------- tiny REST helpers ----------
async function db(path: string, init: RequestInit = {}) {
  const r = await fetch(`${SB_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json",
      Prefer: "return=representation", ...(init.headers ?? {}) },
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`db ${r.status}: ${t}`);
  return t ? JSON.parse(t) : null;
}
function form(obj: Record<string, unknown>, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === "object") form(v as Record<string, unknown>, key, out);
    else out.append(key, String(v));
  }
  return out;
}
async function stripe(path: string, params?: Record<string, unknown>, method = params ? "POST" : "GET") {
  const r = await fetch(`https://api.stripe.com/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${STRIPE_KEY}`, "Stripe-Version": "2024-06-20",
      ...(params ? { "Content-Type": "application/x-www-form-urlencoded" } : {}) },
    body: params ? form(params) : undefined,
  });
  const d = await r.json();
  if (!r.ok) throw new Error(`stripe: ${d?.error?.message ?? r.status}`);
  return d;
}

async function findByRef(ref: string, tables = Object.keys(TABLES)) {
  for (const t of tables) {
    const rows = await db(`${t}?ref=eq.${encodeURIComponent(ref)}&select=*`);
    if (rows?.length) return { table: t, row: rows[0] };
  }
  return null;
}
async function customerFor(email: string, name?: string) {
  const e = email.trim().toLowerCase();
  const found = await db(`stripe_customers?email=eq.${encodeURIComponent(e)}&select=customer_id`);
  if (found?.length) return found[0].customer_id as string;
  const c = await stripe("customers", { email: e, name });
  await db("stripe_customers", { method: "POST", body: JSON.stringify({ email: e, customer_id: c.id }),
    headers: { Prefer: "resolution=ignore-duplicates" } });
  return c.id as string;
}
function backUrl(origin: string | null, back: unknown, fallback: string) {
  const site = origin && SITES.includes(origin) ? origin : SITES[0];
  const hash = typeof back === "string" && /^#[\w\/?=&.-]{0,120}$/.test(back) ? back : fallback;
  return `${site}/${hash}`;
}

async function userOf(req: Request) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token || token === SB_ANON) return null;
  const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_ANON || SB_KEY, Authorization: `Bearer ${token}` } });
  if (!u.ok) return null;
  const user = await u.json();
  if (!user?.id || !user?.email) return null;
  const prof = await db(`profiles?id=eq.${user.id}&select=role,full_name`);
  return { id: user.id as string, email: String(user.email).toLowerCase(), role: (prof?.[0]?.role ?? "member") as string,
    name: (prof?.[0]?.full_name ?? user.email) as string };
}
const isStaffRole = (r?: string) => r === "staff" || r === "admin";
async function creditOf(email: string) {
  const rows = await db(`account_credits?email=eq.${encodeURIComponent(email)}&select=amount`);
  return Math.round((rows ?? []).reduce((a: number, r: any) => a + Number(r.amount), 0) * 100);   // cents
}

// ---------- 1. start a checkout ----------
async function checkout(req: Request, body: any, origin: string | null) {
  const ref = String(body.ref ?? "").trim(), email = String(body.email ?? "").trim().toLowerCase();
  if (!ref || !email) return json({ error: "missing_ref" }, 400, origin);
  const hit = await findByRef(ref);
  if (!hit || hit.row.email.toLowerCase() !== email) return json({ error: "not_found" }, 404, origin);
  const { table, row } = hit, cfg = TABLES[table];
  if (row.status === "cancelled") return json({ error: "cancelled" }, 400, origin);
  if (row.payment_status === "paid") return json({ paid: true }, 200, origin);
  const cents = Math.round(Number(row.price) * 100);
  if (!(cents > 0)) return json({ error: "nothing_to_pay" }, 400, origin);

  // Account credit (gift cards, goodwill) for a signed-in member paying for their own one-time item
  let creditCents = 0;
  if (body.useCredit && !cfg.sub && !NO_CREDIT.has(table)) {
    const u = await userOf(req);
    if (u && u.email === email) creditCents = Math.min(await creditOf(email), cents);
  }
  if (creditCents > 0 && creditCents >= cents) {
    await db("account_credits", { method: "POST", body: JSON.stringify({ email, amount: -cents / 100, reason: `Paid ${ref} with credit`, ref }),
      headers: { Prefer: "return=minimal" } });
    const r2 = await markPaid(table, ref);
    await recordPayment({ ref, email, user_id: r2?.user_id ?? null, amount: cents / 100, currency: "usd", provider: "credit",
      provider_id: `credit-${ref}`, status: "paid", kind: table, description: cfg.label(row) + " (account credit)", receipt_url: null });
    return json({ paid: true, credit: cents / 100 }, 200, origin);
  }

  const customer = await customerFor(row.email, row.name);
  const meta: Record<string, string> = { ref, table, ...(creditCents > 0 ? { credit: String(creditCents) } : {}) };
  const yearly = table === "memberships" && row.billing === "Annual";
  const session = await stripe("checkout/sessions", {
    mode: cfg.sub ? "subscription" : "payment",
    customer,
    client_reference_id: ref,
    line_items: { 0: { quantity: 1, price_data: {
      currency: "usd", unit_amount: cents - creditCents,
      product_data: { name: cfg.label(row), description: `Apex Sports Academy · ${ref}${creditCents ? ` · ${(creditCents / 100).toFixed(2)} paid with credit` : ""}` },
      ...(cfg.sub ? { recurring: { interval: yearly ? "year" : "month" } } : {}),
    } } },
    metadata: meta,
    ...(cfg.sub ? { subscription_data: { metadata: meta } } : { payment_intent_data: { metadata: meta, receipt_email: row.email } }),
    success_url: backUrl(origin, body.back, "#paid=" + ref),
    cancel_url: backUrl(origin, body.cancelBack ?? body.back, "#top").replace(/paid=/, "unpaid="),
  });
  return json({ url: session.url }, 200, origin);
}

// ---------- 2b. member cancellations and staff refunds ----------
const CANCEL_TABLES = ["bookings", "trials", "dropins", "event_entries", "camp_registrations", "league_entries", "memberships", "enrollments", "waitlist"];
const HOURS = 36e5;
async function policy(table: string, row: any): Promise<{ ok: boolean; why?: string }> {
  const now = Date.now();
  const before = (iso: string | null, h: number, why: string) => !iso || new Date(iso).getTime() - now >= h * HOURS ? { ok: true } : { ok: false, why };
  switch (table) {
    case "bookings": return before(row.starts_at, 12, "Court bookings can be cancelled up to 12 hours before. Please call us.");
    case "dropins": return before(row.starts_at, 12, "Drop-ins can be cancelled up to 12 hours before. Please call us.");
    case "trials": return before(row.starts_at, 0, "This class has already started.");
    case "event_entries": {
      const e = (await db(`events?id=eq.${encodeURIComponent(row.event_id)}&select=event_date`))?.[0];
      return before(e ? `${e.event_date}T00:00:00-06:00` : null, 48, "Event entries can be cancelled up to 48 hours before the event.");
    }
    case "camp_registrations": {
      const c = (await db(`camps?id=eq.${encodeURIComponent(row.camp_id)}&select=start_date`))?.[0];
      return before(c?.start_date ? `${c.start_date}T00:00:00-06:00` : null, 24 * 7, "Camp places can be cancelled up to 7 days before camp starts.");
    }
    case "league_entries": {
      const l = (await db(`leagues?id=eq.${encodeURIComponent(row.league_id)}&select=starts_on,status`))?.[0];
      if (l?.status && l.status !== "open") return { ok: false, why: "The league has already started." };
      return before(l?.starts_on ? `${l.starts_on}T00:00:00-06:00` : null, 0, "The league has already started.");
    }
    default: return { ok: true };
  }
}
async function refundRef(ref: string, table: string, row: any) {
  // Card payments go back to the card; credit-paid items go back to credit; pack drop-ins get the class back.
  let refunded = 0; const how: string[] = [];
  const pays = (await db(`payments?ref=eq.${encodeURIComponent(ref)}&status=in.(paid,partially_refunded)&select=*`)) ?? [];
  for (const p of pays) {
    const left = Math.round((Number(p.amount) - Number(p.refunded_amount || 0)) * 100);
    if (left <= 0) continue;
    if (p.provider === "stripe" && String(p.provider_id || "").startsWith("pi_")) {
      await stripe("refunds", { payment_intent: p.provider_id, amount: left, metadata: { ref, reason: "member_cancel" } });
      how.push("card");
    } else if (p.provider === "credit") {
      await db("account_credits", { method: "POST", body: JSON.stringify({ email: String(p.email || row.email).toLowerCase(), amount: left / 100,
        reason: `Refund for ${ref}`, ref }), headers: { Prefer: "return=minimal" } });
      how.push("account credit");
    } else continue;
    await db(`payments?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ status: "refunded", refunded_amount: Number(p.amount) }) });
    refunded += left / 100;
  }
  if (table === "dropins" && row.used_credit) {
    await db("class_credits", { method: "POST", body: JSON.stringify({ email: String(row.email).toLowerCase(), delta: 1,
      reason: `Cancelled drop-in ${ref}`, ref }), headers: { Prefer: "return=minimal" } });
    how.push("class credit");
  }
  if (refunded > 0 && TABLES[table]) await db(`${table}?ref=eq.${encodeURIComponent(ref)}`, { method: "PATCH", body: JSON.stringify({ payment_status: "refunded" }) });
  return { refunded, how };
}
async function cancel(req: Request, body: any, origin: string | null) {
  const u = await userOf(req);
  if (!u) return json({ error: "sign_in_required" }, 401, origin);
  const ref = String(body.ref ?? "").trim().toUpperCase();
  const hit = await findByRef(ref, CANCEL_TABLES);
  if (!hit) return json({ error: "not_found" }, 404, origin);
  const { table, row } = hit, staff = isStaffRole(u.role);
  if (!staff && row.user_id !== u.id && String(row.email).toLowerCase() !== u.email) return json({ error: "not_found" }, 404, origin);
  if (row.status === "cancelled") return json({ ok: true, already: true }, 200, origin);
  if (!staff) { const p = await policy(table, row); if (!p.ok) return json({ error: "too_late", message: p.why }, 400, origin); }

  if (table === "memberships" || table === "enrollments") {
    if (row.stripe_subscription_id && row.payment_status === "paid") {
      await stripe(`subscriptions/${row.stripe_subscription_id}`, { cancel_at_period_end: true });
      return json({ ok: true, endsAtPeriodEnd: true }, 200, origin);
    }
    await db(`${table}?ref=eq.${encodeURIComponent(ref)}`, { method: "PATCH", body: JSON.stringify({ status: "cancelled" }) });
    return json({ ok: true }, 200, origin);
  }
  const doRefund = staff ? body.refund !== false : true;
  const r = doRefund ? await refundRef(ref, table, row) : { refunded: 0, how: [] as string[] };
  await db(`${table}?ref=eq.${encodeURIComponent(ref)}`, { method: "PATCH", body: JSON.stringify({ status: "cancelled" }) });
  return json({ ok: true, refunded: r.refunded, how: r.how }, 200, origin);
}
async function refund(req: Request, body: any, origin: string | null) {
  const u = await userOf(req);
  if (!u || !isStaffRole(u.role)) return json({ error: "staff_only" }, 403, origin);
  const p = (await db(`payments?id=eq.${encodeURIComponent(String(body.payment_id ?? ""))}&select=*`))?.[0];
  if (!p) return json({ error: "not_found" }, 404, origin);
  const left = Math.round((Number(p.amount) - Number(p.refunded_amount || 0)) * 100);
  const want = body.amount == null ? left : Math.round(Number(body.amount) * 100);
  if (!(want > 0) || want > left) return json({ error: "invalid_amount", max: left / 100 }, 400, origin);
  if (p.provider === "stripe" && String(p.provider_id || "").startsWith("pi_")) {
    await stripe("refunds", { payment_intent: p.provider_id, amount: want, metadata: { ref: p.ref, reason: "staff_refund", by: u.email } });
  } else if (p.provider === "credit") {
    await db("account_credits", { method: "POST", body: JSON.stringify({ email: String(p.email).toLowerCase(), amount: want / 100,
      reason: `Refund for ${p.ref}`, ref: p.ref }), headers: { Prefer: "return=minimal" } });
  } else return json({ error: "not_refundable", message: "Subscription invoices are refunded in the Stripe dashboard." }, 400, origin);
  const total = Number(p.refunded_amount || 0) + want / 100, full = Math.abs(total - Number(p.amount)) < 0.005;
  await db(`payments?id=eq.${p.id}`, { method: "PATCH", body: JSON.stringify({ refunded_amount: total, status: full ? "refunded" : "partially_refunded" }) });
  if (full && p.kind && TABLES[p.kind]) await db(`${p.kind}?ref=eq.${encodeURIComponent(p.ref)}`, { method: "PATCH", body: JSON.stringify({ payment_status: "refunded" }) });
  return json({ ok: true, refunded: want / 100, full }, 200, origin);
}

// ---------- 2. card & subscription management for a signed-in member ----------
async function portal(req: Request, body: any, origin: string | null) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const u = await fetch(`${SB_URL}/auth/v1/user`, { headers: { apikey: SB_ANON || SB_KEY, Authorization: `Bearer ${token}` } });
  if (!u.ok) return json({ error: "sign_in_required" }, 401, origin);
  const user = await u.json();
  if (!user?.email) return json({ error: "sign_in_required" }, 401, origin);
  const customer = await customerFor(user.email, user.user_metadata?.full_name);
  const s = await stripe("billing_portal/sessions", { customer, return_url: backUrl(origin, body.back, "#dashboard/payments") });
  return json({ url: s.url }, 200, origin);
}

// ---------- 3. events from Stripe ----------
async function verify(raw: string, header: string) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2)));
  const t = parts.t, sigs = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(WH_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${t}.${raw}`)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  return sigs.some((s) => s.length === hex.length && [...s].reduce((a, c, i) => a | (c.charCodeAt(0) ^ hex.charCodeAt(i)), 0) === 0);
}
async function markPaid(table: string, ref: string, extra: Record<string, unknown> = {}) {
  const cfg = TABLES[table];
  if (!cfg) return null;
  const patch: Record<string, unknown> = { payment_status: "paid", paid_at: new Date().toISOString(), ...extra };
  const rows = await db(`${table}?ref=eq.${encodeURIComponent(ref)}&status=neq.cancelled`, { method: "PATCH", body: JSON.stringify(patch) });
  const row = rows?.[0];
  if (row && cfg.paidStatus && row.status === "pending")
    await db(`${table}?ref=eq.${encodeURIComponent(ref)}`, { method: "PATCH", body: JSON.stringify({ status: cfg.paidStatus }) });
  return row ?? (await findByRef(ref))?.row ?? null;
}
async function recordPayment(p: Record<string, unknown>) {
  await db("payments?on_conflict=provider_id", { method: "POST", body: JSON.stringify(p),
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" } });
}

async function webhook(raw: string, sig: string) {
  if (!WH_SECRET || !(await verify(raw, sig))) return new Response("bad signature", { status: 400 });
  const ev = JSON.parse(raw), o = ev.data.object;

  if (ev.type === "checkout.session.completed" && o.metadata?.ref) {
    const { ref, table } = o.metadata;
    if (o.mode === "subscription") {
      await markPaid(table, ref, { stripe_subscription_id: o.subscription });
    } else if (o.payment_status === "paid") {
      const row = await markPaid(table, ref);
      const credit = Number(o.metadata?.credit || 0);
      if (credit > 0) {
        const em = String(row?.email ?? o.customer_details?.email ?? "").toLowerCase();
        const done = await db(`payments?provider_id=eq.credit-${encodeURIComponent(ref)}&select=id`);
        if (em && !done?.length) {
          await db("account_credits", { method: "POST", body: JSON.stringify({ email: em, amount: -credit / 100, reason: `Paid ${ref} with credit`, ref }),
            headers: { Prefer: "return=minimal" } });
          await recordPayment({ ref, email: em, user_id: row?.user_id ?? null, amount: credit / 100, currency: "usd", provider: "credit",
            provider_id: `credit-${ref}`, status: "paid", kind: table, description: (TABLES[table]?.label(row ?? {}) ?? ref) + " (account credit)", receipt_url: null });
        }
      }
      let receipt: string | null = null;
      try { receipt = (await stripe(`payment_intents/${o.payment_intent}?expand[]=latest_charge`)).latest_charge?.receipt_url ?? null; } catch (_) { /* optional */ }
      await recordPayment({ ref, email: o.customer_details?.email ?? row?.email, user_id: row?.user_id ?? null,
        amount: o.amount_total / 100, currency: o.currency, provider: "stripe", provider_id: o.payment_intent,
        status: "paid", kind: table, description: TABLES[table]?.label(row ?? {}) ?? ref, receipt_url: receipt });
    }
  }

  if (ev.type === "invoice.paid" && o.subscription && o.amount_paid > 0) {
    const sub = await stripe(`subscriptions/${o.subscription}`);
    const { ref, table } = sub.metadata ?? {};
    if (ref && table) {
      const row = await markPaid(table, ref, { stripe_subscription_id: o.subscription });
      await recordPayment({ ref, email: o.customer_email ?? row?.email, user_id: row?.user_id ?? null,
        amount: o.amount_paid / 100, currency: o.currency, provider: "stripe", provider_id: o.id,
        status: "paid", kind: table, description: TABLES[table]?.label(row ?? {}) ?? ref, receipt_url: o.hosted_invoice_url });
    }
  }

  if (ev.type === "invoice.payment_failed" && o.subscription) {
    const sub = await stripe(`subscriptions/${o.subscription}`);
    const { ref, table } = sub.metadata ?? {};
    if (ref && TABLES[table]) await db(`${table}?ref=eq.${encodeURIComponent(ref)}`, { method: "PATCH", body: JSON.stringify({ payment_status: "past_due" }) });
  }

  if (ev.type === "customer.subscription.deleted" && o.metadata?.ref && TABLES[o.metadata.table])
    await db(`${o.metadata.table}?ref=eq.${encodeURIComponent(o.metadata.ref)}`, { method: "PATCH", body: JSON.stringify({ status: "cancelled" }) });

  if (ev.type === "charge.refunded" && o.payment_intent) {
    const full = o.amount_refunded >= o.amount;
    const pays = await db(`payments?provider_id=eq.${o.payment_intent}`, { method: "PATCH",
      body: JSON.stringify({ status: full ? "refunded" : "partially_refunded", refunded_amount: o.amount_refunded / 100 }) });
    const p = pays?.[0];
    if (full && p?.kind && TABLES[p.kind]) await db(`${p.kind}?ref=eq.${encodeURIComponent(p.ref)}`, { method: "PATCH", body: JSON.stringify({ payment_status: "refunded" }) });
  }
  return new Response("ok");
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "method" }, 405, origin);
  const sig = req.headers.get("stripe-signature");
  try {
    if (sig) return await webhook(await req.text(), sig);
    if (!STRIPE_KEY) return json({ error: "payments_not_configured" }, 503, origin);
    const body = await req.json().catch(() => ({}));
    if (body.action === "checkout") return await checkout(req, body, origin);
    if (body.action === "cancel") return await cancel(req, body, origin);
    if (body.action === "refund") return await refund(req, body, origin);
    if (body.action === "portal") return await portal(req, body, origin);
    return json({ error: "unknown_action" }, 400, origin);
  } catch (e) {
    console.error(e);
    return sig ? new Response("error", { status: 500 }) : json({ error: "server_error" }, 500, origin);
  }
});

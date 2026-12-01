// Apex Sports Academy — confirmation emails (Resend) and texts (Twilio)
//
// Called by a database trigger every time a booking, sign-up or message is saved.
// Sends: 1) a confirmation email to the customer, 2) an alert email to staff,
// 3) a text message, only if the customer ticked "Text me my confirmation".
//
// Secrets (Supabase → Edge Functions → Secrets):
//   RESEND_API_KEY       from resend.com → API Keys
//   EMAIL_FROM           e.g. "Apex Sports Academy <bookings@yourdomain.com>" (domain verified in Resend)
//   ACADEMY_EMAIL        where staff alerts go, e.g. info@yourdomain.com
//   TWILIO_ACCOUNT_SID   from twilio.com console (optional: leave out to skip SMS)
//   TWILIO_AUTH_TOKEN
//   TWILIO_FROM          your Twilio number (+12145550123) or Messaging Service SID (MG...)
//   ACADEMY_NAME, ACADEMY_PHONE, ACADEMY_ADDRESS, SITE_URL   shown in messages
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.

import { createClient } from "npm:@supabase/supabase-js@2.119.0";

const env = (k: string) => Deno.env.get(k) ?? "";
const TZ = "America/Chicago";

type Ctx = { name: string; phone: string; address: string; site: string };
type Row = Record<string, any>;
export type Msg = {
  kind: string;               // label for staff, e.g. "court booking"
  to: string | null;          // customer email
  firstName: string;
  subject: string;
  title: string;
  lines: [string, string][];
  next: string[];
  sms: string;
  links?: [string, string][];   // buttons in the email: [label, url]
  extra?: { to: string; subject: string; html: string }[];
};

// ---------- formatting ----------
export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
export const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: TZ, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const timeOnly = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
export const day = (d: string) =>
  new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" });
const usd = (n: unknown) => { const v = Number(n || 0); return "$" + (v % 1 ? v.toFixed(2) : String(v)); };
const hhmm = (t: string) => { const [h, m] = String(t).split(":").map(Number); return `${h % 12 || 12}:${String(m || 0).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`; };
const first = (n: string) => String(n || "").trim().split(/\s+/)[0] || "there";
export const toE164 = (p: string | null | undefined) => {
  if (!p) return null;
  const t = String(p).trim();
  const d = t.replace(/\D/g, "");
  if (t.startsWith("+") && d.length >= 10 && d.length <= 15) return "+" + d;
  if (d.length === 10) return "+1" + d;
  if (d.length === 11 && d.startsWith("1")) return "+" + d;
  return null;
};

// ---------- calendar links ----------
const ADDR = () => env("ACADEMY_ADDRESS") || "1234 Main Street, Frisco, TX 75034";
const gstamp = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
export const gcal = (title: string, start: string, end: string, details = "") =>
  `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${gstamp(new Date(start))}/${gstamp(new Date(end))}` +
  `&location=${encodeURIComponent(ADDR())}&details=${encodeURIComponent(details)}`;
const gcalDay = (title: string, ymd: string) => {
  const d = ymd.replace(/-/g, ""), n = new Date(ymd + "T12:00:00Z"); n.setUTCDate(n.getUTCDate() + 1);
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title)}&dates=${d}/${n.toISOString().slice(0, 10).replace(/-/g, "")}&location=${encodeURIComponent(ADDR())}`;
};

// ---------- what each table's message says ----------
type DB = { from: (t: string) => any };
const one = async (db: DB, table: string, cols: string, key: string, val: unknown): Promise<Row> => {
  const { data } = await db.from(table).select(cols).eq(key, val).maybeSingle();
  return data || {};
};

async function waitItem(db: DB, kind: string, id: string) {
  if (kind === "camp") return (await one(db, "camps", "name", "id", id)).name || "camp";
  if (kind === "event") return (await one(db, "events", "name", "id", id)).name || "event";
  if (kind === "league") return (await one(db, "leagues", "name", "id", id)).name || "league";
  const b = await one(db, "batches", "programs(name)", "id", id);
  return b.programs?.name || "class";
}

export async function build(db: DB, table: string, r: Row, ctx: Ctx): Promise<Msg | null> {
  const A = ctx.name, ref = r.ref ? ` Ref ${r.ref}.` : "";
  const base = { to: r.email || null, firstName: first(r.name) };
  switch (table) {
    case "bookings": {
      const c = await one(db, "courts", "name", "id", r.court_id);
      return { ...base, kind: "court booking", subject: `Court booked: ${r.sport}, ${when(r.starts_at)}`, title: "Your court is booked",
        lines: [["Sport", r.sport], ["When", `${when(r.starts_at)} – ${timeOnly(r.ends_at)}`], ["Court", c.name || ""],
          ["Amount", `${usd(r.price)}${r.member_rate ? " (member rate)" : ""}`]],
        next: ["Check in at the front desk 10 minutes early: show the QR code in your dashboard.", "Free cancellation up to 12 hours before, from My account on our website."],
        links: [["Add to Google Calendar", gcal(`${r.sport} court · ${A}`, r.starts_at, r.ends_at, `${c.name || ""} · Ref ${r.ref}`)], ["View in my dashboard", `${ctx.site}/#dashboard/bookings`]],
        sms: `${A}: ${r.sport} court booked for ${when(r.starts_at)}, ${c.name || ""}.${ref} Free cancellation up to 12h before.` };
    }
    case "trials":
      return { ...base, kind: "free trial class", subject: `Free ${r.sport} class: ${when(r.starts_at)}`, title: "Your free class is booked",
        lines: [["Sport", r.sport], ["When", when(r.starts_at)], ["For", r.player_name || r.name], ["Price", "Free"]],
        next: ["Arrive 10 minutes early in clean, non-marking court shoes.", "Racquets and paddles are provided.", "Your coach will suggest the right program after class."],
        links: [["Add to Google Calendar", gcal(`Free ${r.sport} class · ${A}`, r.starts_at, new Date(new Date(r.starts_at).getTime() + 36e5).toISOString(), `Ref ${r.ref}`)]],
        sms: `${A}: free ${r.sport} class booked for ${when(r.starts_at)}.${ref} Arrive 10 min early in court shoes.` };
    case "memberships": {
      const p = await one(db, "plans", "name", "id", r.plan_id);
      return { ...base, kind: "membership request", subject: `Membership request received: ${p.name || r.plan_id}`, title: "We got your membership request",
        lines: [["Plan", p.name || r.plan_id], ...(r.sport ? [["Sport", r.sport] as [string, string]] : []), ["Billing", r.billing], ["Starts", day(r.start_date)],
          ["Amount", `${usd(r.price)} ${r.billing === "Annual" ? "per year" : "per month"}`]],
        next: ["We'll confirm and activate your membership, usually within one business day.", "Pick up your member card at the front desk on your first visit."],
        sms: `${A}: membership request received (${p.name || r.plan_id}, ${r.billing}).${ref} We'll confirm within 1 business day.` };
    }
    case "enrollments": {
      const b = await one(db, "batches", "days,start_time,programs(name,sport)", "id", r.batch_id);
      const pr = b.programs || {}, sched = `${(b.days || []).join(", ")} at ${b.start_time ? hhmm(b.start_time) : ""}`;
      return { ...base, kind: "coaching enrollment", subject: `Enrolled: ${pr.name || "coaching"} for ${r.player_name}`, title: "Coaching enrollment received",
        lines: [["Program", `${pr.name || ""}${pr.sport ? ` (${pr.sport})` : ""}`], ["Player", `${r.player_name}${r.player_age ? `, age ${r.player_age}` : ""}`], ["Schedule", sched], ["Monthly fee", usd(r.price)]],
        next: ["Arrive 10 minutes early for the first class.", "Your coach confirms the level after week one."],
        sms: `${A}: ${r.player_name} is enrolled in ${pr.name || "coaching"}, ${sched}.${ref}` };
    }
    case "camp_registrations": {
      const c = await one(db, "camps", "name,dates_label", "id", r.camp_id);
      return { ...base, kind: "camp registration", subject: `Camp registration: ${c.name || "camp"} for ${r.camper_name}`, title: "Camp registration received",
        lines: [["Camp", c.name || ""], ["Dates", c.dates_label || ""], ["Camper", `${r.camper_name}${r.camper_age ? `, age ${r.camper_age}` : ""}`], ["Session", r.session], ["Add-ons", r.addons], ["Total", usd(r.price)]],
        next: ["We'll email the packing list and a reminder 3 days before camp.", "Drop-off is at the front desk on day one."],
        sms: `${A}: ${r.camper_name} is registered for ${c.name || "camp"} (${c.dates_label || ""}).${ref}` };
    }
    case "event_entries": {
      const e = await one(db, "events", "name,event_date", "id", r.event_id);
      return { ...base, kind: "event entry", subject: `Entry confirmed: ${e.name || "event"}`, title: "You're entered",
        lines: [["Event", e.name || ""], ["Date", e.event_date ? day(e.event_date) : ""], ["Category", r.category], ...(r.partner ? [["Partner", r.partner] as [string, string]] : []), ["Entry fee", usd(r.price)]],
        next: ["The draw is posted 2 days before the event."],
        links: e.event_date ? [["Add to Google Calendar", gcalDay(`${e.name} · ${A}`, e.event_date)]] : [],
        sms: `${A}: entered in ${e.name || "the event"} (${r.category}).${ref}` };
    }
    case "stringing_orders":
      return { ...base, kind: "stringing order", subject: `Stringing order: ${r.service}`, title: "Stringing order received",
        lines: [["Service", r.service], ["Tension", r.tension || ""], ["Drop-off", day(r.drop_off)], ["Price", usd(r.price)]],
        next: ["Drop your racquet at the front desk.", "We'll text or email when it's ready."],
        sms: `${A}: stringing order received (${r.service}), drop off ${day(r.drop_off)}.${ref}` };
    case "referrals":
      return { ...base, kind: "referral", subject: `Thanks for referring ${r.friend_name}`, title: "Thanks for the referral",
        lines: [["Friend", `${r.friend_name} (${r.friend_email})`]],
        next: [`We've sent ${first(r.friend_name)} an invitation.`, "You both get 10% off your next month once they join."],
        sms: `${A}: thanks for referring ${r.friend_name}! You both get 10% off once they join.`,
        extra: [{ to: r.friend_email, subject: `${r.name} invited you to ${A}`,
          html: shell(ctx, `${esc(r.name)} invited you`, `<p>Hi ${esc(first(r.friend_name))},</p><p>${esc(r.name)} thinks you'd enjoy playing at ${esc(A)}: badminton, pickleball and table tennis under one roof. Join and you both get 10% off your next month.</p>${ctx.site ? `<p><a href="${esc(ctx.site)}" style="display:inline-block;background:#ff5a36;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:700">Book a free class</a></p>` : ""}`) }] };
    case "waitlist": {
      const item = await waitItem(db, r.kind, r.item_id);
      return { ...base, kind: "waitlist sign-up", subject: `You're on the waitlist: ${item}`, title: "You're on the waitlist",
        lines: [["For", item], ["Reference", r.ref || ""]],
        next: ["If a spot opens, we'll email you straight away with a link to grab it.", "Spots are offered in the order people joined."],
        sms: `${A}: you're on the waitlist for ${item}. We'll message you if a spot opens.` };
    }
    case "dropins": {
      const b = await one(db, "batches", "start_time,duration_min,programs(name,sport)", "id", r.batch_id);
      const pr = b.programs || {}, end = new Date(new Date(r.starts_at).getTime() + (b.duration_min || 60) * 60000).toISOString();
      return { ...base, kind: "drop-in class", subject: `Drop-in booked: ${pr.name || "class"}, ${when(r.starts_at)}`, title: "Your drop-in class is booked",
        lines: [["Class", `${pr.name || ""}${pr.sport ? ` (${pr.sport})` : ""}`], ["When", when(r.starts_at)], ["Player", r.player_name],
          ["Paid with", r.used_credit ? "1 class credit" : usd(r.price)]],
        next: ["Show the QR code from your dashboard when you arrive."],
        links: [["Add to Google Calendar", gcal(`${pr.name || "Class"} · ${A}`, r.starts_at, end, `Ref ${r.ref}`)]],
        sms: `${A}: drop-in booked, ${pr.name || "class"} ${when(r.starts_at)}.${ref}` };
    }
    case "pack_purchases":
      return { ...base, kind: "class pack order", subject: `Class pack order: ${r.credits} classes`, title: "Your class pack order",
        lines: [["Pack", `${r.credits} classes`], ["Price", usd(r.price)]],
        next: ["Your classes are added to your account as soon as payment goes through.", "Use them to drop into any coaching class with space."],
        sms: "" };
    case "gift_cards":
      return { ...base, kind: "gift card order", subject: `Gift card order for ${r.recipient_name}`, title: "Your gift card order",
        lines: [["For", `${r.recipient_name} (${r.recipient_email})`], ["Amount", usd(r.amount)]],
        next: ["We email the gift card code to them as soon as payment goes through.", "Gift cards never expire."], sms: "" };
    case "league_entries": {
      const l = await one(db, "leagues", "name,sport,format,starts_on", "id", r.league_id);
      return { ...base, kind: "league entry", subject: `League entry: ${l.name || "league"}`, title: "You're in the league",
        lines: [["League", l.name || ""], ["Format", l.format === "ladder" ? "Challenge ladder" : "Round robin"], ...(l.starts_on ? [["Starts", day(l.starts_on)] as [string, string]] : []),
          ["Entry fee", Number(r.price) > 0 ? usd(r.price) : "Free"]],
        next: ["Your matches and the standings are in your dashboard under Leagues.", "Report scores there after each match."],
        links: [["See standings", `${ctx.site}/#leagues`]],
        sms: `${A}: you're entered in ${l.name || "the league"}.${ref}` };
    }
    case "reviews":
      return { kind: `review (${r.rating}★) waiting for approval`, to: null, firstName: first(r.display_name), subject: "", title: "",
        lines: [["Rating", "★".repeat(r.rating)], ["About", r.about], ["Review", r.body]], next: [], sms: "" };
    case "payments":
      if (r.status !== "paid" || !r.email) return null;
      return { ...base, firstName: "there", kind: "payment", subject: `Payment received: ${usd(r.amount)}`, title: "Payment received. Thank you!",
        lines: [["For", r.description || r.ref || ""], ["Amount", usd(r.amount)], ["Reference", r.ref || ""]],
        next: r.receipt_url ? [`Your receipt: ${r.receipt_url}`] : [], sms: "" };
    case "contact_messages":
      return { kind: "contact message", to: r.email || null, firstName: first(r.name), subject: `We got your message`, title: "Thanks for getting in touch",
        lines: [["Your message", r.message || ""]], next: ["We usually reply within one business day."], sms: "" };
    default:
      return null;
  }
}

// ---------- email templates ----------
function shell(ctx: Ctx, title: string, inner: string) {
  const foot = [ctx.address, ctx.phone].filter(Boolean).map(esc).join(" · ");
  return `<!doctype html><html><body style="margin:0;background:#eef3ff;font-family:Arial,Helvetica,sans-serif;color:#0d1526">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:16px;overflow:hidden">
<tr><td style="background:#0f34a3;color:#fff;padding:18px 24px;font-size:20px;font-weight:700">${esc(ctx.name)}</td></tr>
<tr><td style="padding:24px"><h1 style="margin:0 0 12px;font-size:24px">${title}</h1>${inner}</td></tr>
<tr><td style="padding:16px 24px;background:#f5f7fc;color:#4a5570;font-size:13px">${foot}${ctx.site ? `<br><a href="${esc(ctx.site)}" style="color:#1747d1">${esc(ctx.site.replace(/^https?:\/\//, ""))}</a>` : ""}</td></tr>
</table></td></tr></table></body></html>`;
}
const table = (lines: [string, string][]) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #dbe3f5;border-radius:10px;margin:12px 0">${lines
    .map(([k, v]) => `<tr><td style="padding:10px 14px;color:#4a5570;width:120px;border-bottom:1px solid #eef1f8;vertical-align:top">${esc(k)}</td><td style="padding:10px 14px;font-weight:700;border-bottom:1px solid #eef1f8;white-space:pre-wrap">${esc(v)}</td></tr>`).join("")}</table>`;
export function customerHtml(ctx: Ctx, m: Msg, ref?: string) {
  return shell(ctx, esc(m.title), `<p>Hi ${esc(m.firstName)},</p>${ref ? `<p style="margin:0">Reference number</p><p style="font-size:26px;font-weight:700;margin:4px 0 8px;letter-spacing:1px">${esc(ref)}</p>` : ""}${table(m.lines)}${m.links?.length ? `<p style="margin:14px 0 4px">${m.links.map(([l, u]) => `<a href="${esc(u)}" style="display:inline-block;margin:0 8px 8px 0;background:#1747d1;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:700;font-size:14px">${esc(l)}</a>`).join("")}</p>` : ""}${m.next.length ? `<p style="font-weight:700;margin:16px 0 6px">What happens next</p><ul style="margin:0;padding-left:20px;color:#333">${m.next.map((n) => `<li style="margin:4px 0">${esc(n)}</li>`).join("")}</ul>` : ""}${ctx.phone ? `<p style="margin-top:18px">Questions? Reply to this email or call ${esc(ctx.phone)}.</p>` : ""}`);
}
export function staffHtml(ctx: Ctx, m: Msg, r: Row) {
  return shell(ctx, `New ${esc(m.kind)}${r.ref ? ` · ${esc(r.ref)}` : ""}`, `${table([["Name", r.name || ""], ["Email", r.email || ""], ["Phone", r.phone || ""], ...m.lines])}<p style="color:#4a5570;font-size:13px">Status: ${esc(r.status || "new")}. Manage it in Supabase → Table Editor → ${esc(r.__table || "")}.</p>`);
}

// ---------- senders ----------
async function sendEmail(to: string, subject: string, html: string, replyTo?: string) {
  if (!env("RESEND_API_KEY") || !env("EMAIL_FROM")) return "skipped (no RESEND_API_KEY / EMAIL_FROM)";
  const body = JSON.stringify({ from: env("EMAIL_FROM"), to: [to], subject, html, ...(replyTo ? { reply_to: replyTo } : {}) });
  // Resend allows a few requests per second: wait and retry when it says "slow down" (429) or has a hiccup (5xx).
  for (let attempt = 0; ; attempt++) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
      body,
    });
    if (r.ok) return "sent";
    if ((r.status === 429 || r.status >= 500) && attempt < 4) {
      await new Promise((res) => setTimeout(res, 600 * (attempt + 1) + Math.random() * 400));
      continue;
    }
    return `error ${r.status}: ${await r.text()}`;
  }
}
async function sendSms(to: string, body: string) {
  const sid = env("TWILIO_ACCOUNT_SID"), tok = env("TWILIO_AUTH_TOKEN"), from = env("TWILIO_FROM");
  if (!sid || !tok || !from) return "skipped (Twilio not configured)";
  const p = new URLSearchParams({ To: to, Body: body.slice(0, 600) });
  if (from.startsWith("MG")) p.set("MessagingServiceSid", from); else p.set("From", from);
  const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(`${sid}:${tok}`), "Content-Type": "application/x-www-form-urlencoded" },
    body: p,
  });
  return r.ok ? "sent" : `error ${r.status}: ${await r.text()}`;
}

// ---------- entry point ----------
const SITES = (env("SITE_URLS") || "https://txprosper-projectshowcase.com,https://apex-sports-academy.pages.dev")
  .split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
let ORIGIN: string | null = null;
const cors = () => ({
  "Access-Control-Allow-Origin": ORIGIN && SITES.includes(ORIGIN) ? ORIGIN : SITES[0],
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
});
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json", ...cors() } });

const ctxOf = (): Ctx => ({ name: env("ACADEMY_NAME") || "Apex Sports Academy", phone: env("ACADEMY_PHONE"),
  address: env("ACADEMY_ADDRESS"), site: env("SITE_URL") || SITES[0] });

// ---------- 1. automatic confirmations ----------
// The database trigger posts {table, id}. Nothing is trusted from the request: the row is
// re-read here, and only a row created in the last 15 minutes that hasn't been notified yet
// is sent. notified_at is set first, so each row is emailed/texted at most once.
const NOTIFY_TABLES = ["bookings", "trials", "memberships", "enrollments", "camp_registrations", "event_entries",
  "stringing_orders", "referrals", "contact_messages", "payments", "waitlist", "dropins", "pack_purchases", "gift_cards",
  "league_entries", "reviews"];

async function onNewRow(db: any, t: string, id: string) {
  if (!NOTIFY_TABLES.includes(t) || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "bad request" }, 400);
  const since = new Date(Date.now() - 15 * 60_000).toISOString();
  const { data: rows, error } = await db.from(t).update({ notified_at: new Date().toISOString() })
    .eq("id", id).is("notified_at", null).gte("created_at", since).select("*");
  if (error) throw new Error(error.message);
  const r = rows?.[0];
  if (!r) return json({ skipped: "already sent or too old" });
  const ctx = ctxOf();
  const m = await build(db, t, r, ctx);
  Object.defineProperty(r, "__table", { value: t, enumerable: false });
  if (!m) return json({ skipped: t });
  const out: Record<string, string> = {};
  if (m.to) out.customer = await sendEmail(m.to, m.subject, customerHtml(ctx, m, r.ref), env("ACADEMY_EMAIL") || undefined);
  for (const [i, x] of (m.extra || []).entries()) out["extra" + i] = await sendEmail(x.to, x.subject, x.html, m.to || undefined);
  if (env("ACADEMY_EMAIL") && t !== "payments")
    out.staff = await sendEmail(env("ACADEMY_EMAIL"), `New ${m.kind}${r.ref ? ` ${r.ref}` : ""}: ${r.name || ""}`, staffHtml(ctx, m, r), m.to || undefined);
  if (m.sms && r.ref && r.phone) {
    const { data: w } = await db.from("waivers").select("sms_ok").eq("ref", r.ref).maybeSingle();
    const ph = toE164(r.phone);
    out.sms = !w?.sms_ok ? "not requested" : !ph ? "invalid phone" : await sendSms(ph, `${m.sms} Reply STOP to opt out.`);
  }
  console.log(JSON.stringify({ table: t, ref: r.ref, ...out }));
  return json(out);
}

// ---------- 2. staff messages to members ----------
type Person = { id: string | null; email: string; name: string; phone: string | null; sms: boolean; sport: string };

async function staffUser(req: Request, db: any) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const u = await fetch(`${env("SUPABASE_URL")}/auth/v1/user`,
    { headers: { apikey: env("SUPABASE_ANON_KEY") || env("SUPABASE_SERVICE_ROLE_KEY"), Authorization: `Bearer ${token}` } });
  if (!u.ok) return null;
  const user = await u.json();
  if (!user?.id) return null;
  const { data: p } = await db.from("profiles").select("role,full_name").eq("id", user.id).maybeSingle();
  return p && ["staff", "admin", "coach"].includes(p.role) ? { id: user.id as string, name: (p.full_name || user.email) as string, role: p.role as string } : null;
}

async function everyone(): Promise<Person[]> {
  const key = env("SUPABASE_SERVICE_ROLE_KEY"), out: Person[] = [];
  for (let page = 1; page <= 20; page++) {
    const r = await fetch(`${env("SUPABASE_URL")}/auth/v1/admin/users?page=${page}&per_page=500`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    if (!r.ok) throw new Error(`users ${r.status}`);
    const users = (await r.json()).users || [];
    for (const u of users) {
      if (!u.email) continue;
      const m = u.user_metadata || {};
      out.push({ id: u.id, email: String(u.email).toLowerCase(), name: m.full_name || "", phone: m.phone || u.phone || null,
        sms: m.sms_ok === true, sport: String(m.sport || "") });
    }
    if (users.length < 500) break;
  }
  return out;
}

async function audience(db: any, a: any): Promise<Person[]> {
  const people = await everyone(), v = String(a?.value ?? "").trim().toLowerCase();
  switch (a?.type) {
    case "all": return people;
    case "sport": return people.filter((p) => v && p.sport.toLowerCase().includes(v));
    case "members": {
      const { data } = await db.from("memberships").select("email").eq("status", "active");
      const set = new Set((data || []).map((x: any) => String(x.email).toLowerCase()));
      return people.filter((p) => set.has(p.email));
    }
    case "one": return people.filter((p) => p.email === v);
    case "batch": {
      const { data } = await db.from("enrollments").select("user_id,email,name,phone").eq("batch_id", String(a?.value ?? "")).neq("status", "cancelled");
      const byEmail = new Map(people.map((p) => [p.email, p]));
      const seen = new Set<string>(), out: Person[] = [];
      for (const e of data || []) {
        const em = String(e.email).toLowerCase();
        if (seen.has(em)) continue; seen.add(em);
        out.push(byEmail.get(em) ?? { id: e.user_id, email: em, name: e.name || "", phone: e.phone, sms: false, sport: "" });
      }
      return out;
    }
    default: return [];
  }
}

async function broadcast(req: Request, db: any, body: any) {
  const staff = await staffUser(req, db);
  if (!staff) return json({ error: "staff_only" }, 403);
  if (staff.role === "coach") {
    if (body.audience?.type !== "batch") return json({ error: "staff_only" }, 403);
    const { data: b } = await db.from("batches").select("coach_id").eq("id", String(body.audience.value ?? "")).maybeSingle();
    if (!b || b.coach_id !== staff.id) return json({ error: "staff_only" }, 403);
  }
  const subject = String(body.subject ?? "").trim().slice(0, 150);
  const message = String(body.message ?? "").trim().slice(0, 5000);
  const wantEmail = body.email === true, wantSms = body.sms === true;
  const people = await audience(db, body.audience);
  const texts = people.filter((p) => p.sms && toE164(p.phone));
  if (body.preview) return json({ people: people.length, sms: texts.length,
    emailReady: !!(env("RESEND_API_KEY") && env("EMAIL_FROM")), smsReady: !!(env("TWILIO_ACCOUNT_SID") && env("TWILIO_AUTH_TOKEN") && env("TWILIO_FROM")) });
  if (!subject || !message) return json({ error: "missing" }, 400);
  if (!people.length) return json({ error: "no_recipients" }, 400);
  if (people.length > 2000) return json({ error: "too_many" }, 400);

  const ctx = ctxOf(), notes: string[] = [];
  let emailed = 0, texted = 0;
  if (wantEmail) {
    if (!env("RESEND_API_KEY") || !env("EMAIL_FROM")) notes.push("Email isn't set up yet, so nothing was emailed.");
    else for (let i = 0; i < people.length; i += 100) {
      const chunk = people.slice(i, i + 100);
      const r = await fetch("https://api.resend.com/emails/batch", {
        method: "POST",
        headers: { Authorization: `Bearer ${env("RESEND_API_KEY")}`, "Content-Type": "application/json" },
        body: JSON.stringify(chunk.map((p) => ({ from: env("EMAIL_FROM"), to: [p.email], subject,
          ...(env("ACADEMY_EMAIL") ? { reply_to: env("ACADEMY_EMAIL") } : {}),
          html: shell(ctx, esc(subject), `<p>Hi ${esc(first(p.name))},</p><div style="white-space:pre-wrap;line-height:1.55">${esc(message)}</div>${ctx.site ? `<p style="margin-top:18px"><a href="${esc(ctx.site)}/#dashboard/messages" style="color:#1747d1">View in your dashboard</a></p>` : ""}`) }))),
      });
      if (r.ok) emailed += chunk.length; else notes.push(`Email error ${r.status}: ${(await r.text()).slice(0, 200)}`);
    }
  }
  if (wantSms) {
    if (!env("TWILIO_ACCOUNT_SID") || !env("TWILIO_AUTH_TOKEN") || !env("TWILIO_FROM")) notes.push("Texting isn't set up yet, so no texts were sent.");
    else for (const p of texts) {
      const res = await sendSms(toE164(p.phone)!, `${ctx.name}: ${message}`.slice(0, 300) + " Reply STOP to opt out.");
      if (res === "sent") texted++; else if (notes.length < 6) notes.push(`Text to ${p.email}: ${res.slice(0, 160)}`);
    }
  }
  const via = ["portal", ...(emailed ? ["email"] : []), ...(texted ? ["sms"] : [])];
  const { data: a, error } = await db.from("announcements").insert({ sent_by: staff.id, sent_by_name: staff.name, subject, message,
    audience: body.audience ?? null, channels: via, recipients: people.length, emailed, texted }).select("id").single();
  if (error) throw new Error(error.message);
  const rows = people.map((p) => ({ announcement_id: a.id, user_id: p.id, email: p.email, subject, message, via }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error: e2 } = await db.from("member_messages").insert(rows.slice(i, i + 500));
    if (e2) throw new Error(e2.message);
  }
  console.log(JSON.stringify({ broadcast: a.id, people: people.length, emailed, texted }));
  return json({ ok: true, people: people.length, emailed, texted, notes });
}

// ---------- 3. background jobs (database cron + triggers, authenticated with the private cron_key) ----------
async function keyOk(db: any, key: unknown) {
  if (typeof key !== "string" || key.length < 32) return false;
  const { data } = await db.from("app_settings").select("value").eq("key", "cron_key").maybeSingle();
  return !!data?.value && data.value === key;
}
async function smsOk(db: any, ref: string | null) {
  if (!ref) return false;
  const { data } = await db.from("waivers").select("sms_ok").eq("ref", ref).maybeSingle();
  return !!data?.sms_ok;
}
async function remind(db: any, ctx: Ctx, r: Row, what: string, start: string, extra: [string, string][], link?: [string, string]) {
  const m: Msg = { kind: "reminder", to: r.email, firstName: first(r.name), subject: `Reminder: ${what}, ${when(start)}`, title: "See you soon",
    lines: [["What", what], ["When", when(start)], ...extra], next: ["Arrive 10 minutes early and show the QR code in your dashboard.", "Need to change plans? Cancel from My account."],
    links: link ? [link] : [], sms: "" };
  const out: string[] = [await sendEmail(r.email, m.subject, customerHtml(ctx, m, r.ref), env("ACADEMY_EMAIL") || undefined)];
  const ph = toE164(r.phone);
  if (ph && await smsOk(db, r.ref)) out.push(await sendSms(ph, `${ctx.name} reminder: ${what}, ${when(start)}. Reply STOP to opt out.`));
  return out.join("/");
}
async function claim(db: any, table: string, col: string, from: Date, to: Date, timeCol = "starts_at", sel = "*") {
  const { data, error } = await db.from(table).update({ [col]: new Date().toISOString() }).is(col, null).neq("status", "cancelled")
    .gte(timeCol, from.toISOString()).lte(timeCol, to.toISOString()).select(sel);
  if (error) throw new Error(`${table}: ${error.message}`);
  return data || [];
}
const localYmd = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: TZ });
async function cronTick(db: any) {
  const ctx = ctxOf(), now = Date.now(), H = 36e5, log: Record<string, number> = {};
  const at = (h: number) => new Date(now + h * H);
  const count = (k: string) => (log[k] = (log[k] || 0) + 1);
  // court bookings
  for (const b of await claim(db, "bookings", "reminded_24_at", at(20), at(26), "starts_at", "*, courts(name)")) {
    await remind(db, ctx, b, `${b.sport} court`, b.starts_at, [["Court", b.courts?.name || ""]], ["Add to Google Calendar", gcal(`${b.sport} court · ${ctx.name}`, b.starts_at, b.ends_at)]); count("booking24"); }
  for (const b of await claim(db, "bookings", "reminded_2_at", at(1), at(3), "starts_at", "*, courts(name)")) {
    const ph = toE164(b.phone);
    if (ph && await smsOk(db, b.ref)) await sendSms(ph, `${ctx.name}: your ${b.sport} court (${b.courts?.name || ""}) starts at ${when(b.starts_at)}. See you soon! Reply STOP to opt out.`);
    else await remind(db, ctx, b, `${b.sport} court`, b.starts_at, [["Court", b.courts?.name || ""]]);
    count("booking2"); }
  // free classes
  for (const t of await claim(db, "trials", "reminded_24_at", at(20), at(26))) { await remind(db, ctx, t, `Free ${String(t.sport).toLowerCase()} class`, t.starts_at, [["For", t.player_name || t.name]]); count("trial24"); }
  for (const t of await claim(db, "trials", "reminded_2_at", at(1), at(3))) {
    const ph = toE164(t.phone);
    if (ph && await smsOk(db, t.ref)) await sendSms(ph, `${ctx.name}: your free ${t.sport} class starts at ${when(t.starts_at)}. Bring court shoes! Reply STOP to opt out.`);
    else await remind(db, ctx, t, `Free ${String(t.sport).toLowerCase()} class`, t.starts_at, []);
    count("trial2"); }
  // drop-ins
  for (const d of await claim(db, "dropins", "reminded_24_at", at(20), at(26), "starts_at", "*, batches(programs(name))")) {
    await remind(db, ctx, d, `${d.batches?.programs?.name || "Drop-in class"}`, d.starts_at, [["Player", d.player_name]]); count("dropin24"); }
  // events: the day before
  const tomorrow = localYmd(at(24));
  const { data: evs } = await db.from("events").select("id,name,event_date").eq("event_date", tomorrow);
  for (const e of evs || []) {
    const { data: rows } = await db.from("event_entries").update({ reminded_at: new Date().toISOString() }).eq("event_id", e.id).is("reminded_at", null).neq("status", "cancelled").select("*");
    for (const x of rows || []) { await remind(db, ctx, { ...x }, e.name, `${e.event_date}T09:00:00-06:00`, [["Category", x.category]]); count("event"); }
  }
  // camps: 3 days before
  const in3 = localYmd(at(72));
  const { data: cps } = await db.from("camps").select("id,name,dates_label,start_date").eq("start_date", in3);
  for (const c of cps || []) {
    const { data: rows } = await db.from("camp_registrations").update({ reminded_at: new Date().toISOString() }).eq("camp_id", c.id).is("reminded_at", null).neq("status", "cancelled").select("*");
    for (const x of rows || []) {
      const m: Msg = { kind: "camp reminder", to: x.email, firstName: first(x.name), subject: `${c.name} starts ${day(c.start_date)}`, title: "Camp starts in 3 days",
        lines: [["Camp", c.name], ["Dates", c.dates_label], ["Camper", x.camper_name], ["Session", x.session]],
        next: ["Pack: court shoes, a water bottle, a snack and comfortable clothes.", "Drop-off is at the front desk; rackets and paddles are provided.", "Tell us about any allergies or medical needs by replying to this email."], sms: "" };
      await sendEmail(x.email, m.subject, customerHtml(ctx, m, x.ref), env("ACADEMY_EMAIL") || undefined); count("camp");
    }
  }
  // the day after: ask for a review (one email per person per run)
  const asked = new Set<string>();
  for (const [t, label] of [["bookings", "court booking"], ["trials", "free class"]] as const) {
    for (const r of await claim(db, t, "review_asked_at", at(-48), at(-18))) {
      const em = String(r.email).toLowerCase();
      if (asked.has(em)) continue; asked.add(em);
      const m: Msg = { kind: "review request", to: em, firstName: first(r.name), subject: `How was your ${label}?`, title: `How was your ${label}?`,
        lines: [], next: ["It takes 30 seconds and helps other players find us.", "Something not right? Just reply to this email and we'll fix it."],
        links: [["Leave a review", `${ctx.site}/#dashboard/reviews?ref=${encodeURIComponent(r.ref)}`]], sms: "" };
      await sendEmail(em, m.subject, customerHtml(ctx, m), env("ACADEMY_EMAIL") || undefined); count("review_ask");
    }
  }
  console.log(JSON.stringify({ cron: log }));
  return json({ ok: true, ...log });
}
async function waitlistOffer(db: any, id: string) {
  const { data: w } = await db.from("waitlist").select("*").eq("id", id).maybeSingle();
  if (!w || w.status !== "offered") return json({ skipped: true });
  const ctx = ctxOf(), item = await waitItem(db, w.kind, w.item_id);
  const flow = { camp: "camp", event: "event", batch: "coach", league: "league" }[w.kind as string] || "book";
  const m: Msg = { kind: "waitlist offer", to: w.email, firstName: first(w.name), subject: `A spot opened: ${item}`, title: "Good news: a spot just opened",
    lines: [["For", item]], next: ["Spots go to whoever books first, so grab it soon.", "Not interested any more? Ignore this email."],
    links: [["Book my spot", `${ctx.site}/#offer=${flow}:${encodeURIComponent(w.item_id)}`]], sms: "" };
  const out: Record<string, string> = { email: await sendEmail(w.email, m.subject, customerHtml(ctx, m, w.ref), env("ACADEMY_EMAIL") || undefined) };
  const ph = toE164(w.phone);
  if (ph && await smsOk(db, w.ref)) out.sms = await sendSms(ph, `${ctx.name}: a spot opened for ${item}. Book it at ${ctx.site}/#offer=${flow}:${encodeURIComponent(w.item_id)} Reply STOP to opt out.`);
  return json(out);
}
async function giftDeliver(db: any, id: string) {
  const { data: g } = await db.from("gift_cards").update({ delivered_at: new Date().toISOString() }).eq("id", id).is("delivered_at", null).not("code", "is", null).select("*");
  const c = g?.[0];
  if (!c) return json({ skipped: true });
  const ctx = ctxOf();
  const html = shell(ctx, `${esc(first(c.name))} sent you a gift card`, `<p>Hi ${esc(first(c.recipient_name))},</p>${c.message ? `<p style="white-space:pre-wrap;background:#f5f7fc;border-radius:10px;padding:14px">${esc(c.message)}</p>` : ""}<p>You've got <b>${usd(c.amount)}</b> to spend at ${esc(ctx.name)}: courts, classes, camps and more.</p><p style="margin:0">Your gift card code</p><p style="font-size:28px;font-weight:700;letter-spacing:2px;margin:6px 0 16px">${esc(c.code)}</p><p>To use it: create a free account or log in, open <b>Wallet</b> in your dashboard, and enter the code. It never expires.</p><p><a href="${esc(ctx.site)}/#dashboard/wallet" style="display:inline-block;background:#1747d1;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:700">Redeem my gift card</a></p>`);
  const a = await sendEmail(c.recipient_email, `${c.name} sent you a ${usd(c.amount)} gift card`, html, c.email);
  const m: Msg = { kind: "gift card delivered", to: c.email, firstName: first(c.name), subject: `Your gift card was delivered to ${c.recipient_name}`, title: "Gift card delivered",
    lines: [["To", `${c.recipient_name} (${c.recipient_email})`], ["Amount", usd(c.amount)]], next: ["They can redeem it from their dashboard wallet."], sms: "" };
  const b = await sendEmail(c.email, m.subject, customerHtml(ctx, m, c.ref));
  return json({ recipient: a, buyer: b });
}

export async function handler(req: Request, db?: any) {
  ORIGIN = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response(null, { headers: cors() });
  if (req.method !== "POST") return json({ ok: true });
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  db ??= createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), { auth: { persistSession: false } });
  try {
    if (body?.action === "broadcast") return await broadcast(req, db, body);
    if (["cron", "waitlist_offer", "gift_deliver"].includes(body?.action)) {
      if (!(await keyOk(db, body.key))) return json({ error: "forbidden" }, 403);
      if (body.action === "cron") return await cronTick(db);
      if (body.action === "waitlist_offer") return await waitlistOffer(db, String(body.id));
      return await giftDeliver(db, String(body.id));
    }
    if (body?.table && body?.id) return await onNewRow(db, String(body.table), String(body.id));
    return json({ error: "unknown request" }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: "server_error" }, 500);
  }
}

Deno.serve((req) => handler(req));

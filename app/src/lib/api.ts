import { supabase } from './supabase';

export type Sport = 'Badminton' | 'Pickleball' | 'Table tennis';
export const SPORTS: Sport[] = ['Badminton', 'Pickleball', 'Table tennis'];
export const RATE: Record<Sport, number> = { Badminton: 30, Pickleball: 28, 'Table tennis': 14 };
export const unitOf = (s: Sport) => (s === 'Table tennis' ? 'table' : 'court');

/* ---------- formatting ---------- */
export const money = (n: number) => '$' + (Math.round(n * 100) / 100).toFixed(n % 1 ? 2 : 0);
export const fmtH = (h: number) => {
  const hh = Math.floor(h);
  const m = h % 1 ? ':30' : '';
  return `${hh % 12 || 12}${m} ${hh < 12 ? 'am' : 'pm'}`;
};
export const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const nextDays = (n: number) => {
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(t);
    d.setDate(t.getDate() + i);
    return d;
  });
};
export const dayLabel = (ds: string) =>
  new Date(ds + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const TZ = 'America/Chicago';
export const when = (t: string) =>
  new Date(t).toLocaleString('en-US', { timeZone: TZ, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
export const timeOnly = (t: string) =>
  new Date(t).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
export const relative = (t: string) => {
  const ms = new Date(t).getTime() - Date.now();
  const h = Math.round(ms / 36e5);
  const d = Math.round(ms / 864e5);
  if (ms < 0) return 'Happening now';
  if (h < 1) return 'Within the hour';
  if (h < 20) return `In ${h} hour${h > 1 ? 's' : ''}`;
  if (d <= 1) return 'Tomorrow';
  return `In ${d} days`;
};

/* ---------- courts ---------- */
export type GridRow = { court_id: number; court_name: string; start_hour: number; booked: boolean };
export async function courtGrid(sport: Sport, date: string): Promise<GridRow[]> {
  const { data, error } = await supabase.rpc('court_grid', { p_sport: sport, p_date: date });
  if (error) throw error;
  return (data ?? []).map((r: any) => ({ ...r, start_hour: +r.start_hour }));
}
/** Free start times (after now, for today) with the free courts at each. */
export function freeTimes(rows: GridRow[], date: string) {
  const now = new Date();
  const today = date === iso(now);
  const nowH = today ? now.getHours() + now.getMinutes() / 60 : -1;
  const by = new Map<number, GridRow[]>();
  for (const r of rows) {
    if (r.start_hour <= nowH) continue;
    if (!by.has(r.start_hour)) by.set(r.start_hour, []);
    if (!r.booked) by.get(r.start_hour)!.push(r);
  }
  return [...by.entries()].filter(([, f]) => f.length).sort((a, b) => a[0] - b[0]).map(([h, free]) => ({ h, free }));
}
/** After 9 pm, show tomorrow. */
export const boardDate = () => {
  const n = new Date();
  if (n.getHours() >= 21) n.setDate(n.getDate() + 1);
  return iso(n);
};

/* ---------- submit a booking / sign-up (same RPC as the website) ---------- */
const ERRS: Record<string, string> = {
  slot_taken: 'That time was just booked. Please pick another time.',
  time_passed: 'That time has already passed. Please pick a later time.',
  outside_hours: 'That runs past closing time. Pick an earlier time or a shorter booking.',
  batch_full: 'That class is full on that day.',
  no_class_that_day: "That class doesn't run on that day.",
  invalid_contact: 'Please check your name, email and phone.',
  rate_limited: 'Too many tries in a short time. Please wait a minute.',
  waiver_required: 'Please tick the box to agree to the academy rules and waiver.',
};
export const errorText = (e: any) => {
  const m = String(e?.message ?? e ?? '');
  const k = Object.keys(ERRS).find((c) => m.includes(c));
  return k ? ERRS[k] : 'Something went wrong. Please try again, or call us at (214) 555-0123.';
};
export type FlowResult = { ref: string; price?: number; court?: string; starts_at?: string; ends_at?: string; used_credit?: boolean; preferred_taken?: boolean };
export async function submitFlow(flow: string, data: Record<string, unknown>): Promise<FlowResult> {
  const { data: res, error } = await supabase.rpc('submit_flow', { p_flow: flow, p_data: data });
  if (error) throw new Error(errorText(error));
  return res as FlowResult;
}

/* ---------- edge functions ---------- */
async function fn(name: string, body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let j: any = null;
    try {
      j = await (error as any).context?.json();
    } catch {}
    const e: any = new Error(j?.message || j?.error || 'error');
    e.code = j?.error;
    throw e;
  }
  return data as any;
}
/** Starts payment. Returns {paid} when credit covered it, or {url} for Stripe Checkout. */
export const checkout = (ref: string, email: string, useCredit: boolean, back = '#app-paid=' + ref) =>
  fn('payments', { action: 'checkout', ref, email, useCredit, back }) as Promise<{ url?: string; paid?: boolean; credit?: number }>;
export const cancelRef = (ref: string) =>
  fn('payments', { action: 'cancel', ref }) as Promise<{ refunded?: number; how?: string[]; endsAtPeriodEnd?: boolean }>;

/* ---------- catalog ---------- */
export type Program = { id: string; sport: Sport; name: string; age: string; level: string; desc: string; days: string[]; h: number; price: number; left?: number };
export async function programs(): Promise<Program[]> {
  const [bt, bs] = await Promise.all([supabase.from('batches').select('*, programs(*)').order('id'), supabase.rpc('batch_spots')]);
  if (bt.error) throw bt.error;
  const left = new Map(((bs.data as any[]) ?? []).map((r) => [r.batch_id, r.spots_left]));
  return (bt.data ?? [])
    .filter((b: any) => b.programs)
    .map((b: any) => {
      const [hh, mm] = String(b.start_time).split(':').map(Number);
      return {
        id: b.id, sport: b.programs.sport, name: b.programs.name, age: b.programs.age_group, level: b.programs.level,
        desc: b.programs.description ?? '', days: b.days ?? [], h: hh + (mm || 0) / 60, price: +b.programs.monthly_price, left: left.get(b.id),
      };
    });
}

/* ---------- my account ---------- */
export type Item = {
  kind: 'Court' | 'Trial class' | 'Drop-in';
  ref: string; title: string; sub: string; starts: string; ends: string; status: string; pay: string; price: number; canCancel: boolean;
};
export async function myItems(): Promise<Item[]> {
  const q = (t: string, sel: string) => supabase.from(t).select(sel).order('starts_at', { ascending: false }).limit(100);
  const [b, t, d] = await Promise.all([q('bookings', '*, courts(name)'), q('trials', '*'), q('dropins', '*, batches(duration_min, programs(name,sport))')]);
  const twelve = 12 * 36e5;
  const out: Item[] = [];
  for (const x of (b.data as any[]) ?? [])
    out.push({ kind: 'Court', ref: x.ref, title: `${x.sport} court`, sub: x.courts?.name ?? '', starts: x.starts_at, ends: x.ends_at, status: x.status, pay: x.payment_status, price: +x.price,
      canCancel: x.status !== 'cancelled' && new Date(x.starts_at).getTime() - Date.now() > twelve });
  for (const x of (t.data as any[]) ?? [])
    out.push({ kind: 'Trial class', ref: x.ref, title: `Free ${x.sport} class`, sub: x.player_name ? `For ${x.player_name}` : x.age_group, starts: x.starts_at,
      ends: new Date(new Date(x.starts_at).getTime() + 36e5).toISOString(), status: x.status, pay: 'free', price: 0,
      canCancel: x.status !== 'cancelled' && new Date(x.starts_at).getTime() > Date.now() });
  for (const x of (d.data as any[]) ?? [])
    out.push({ kind: 'Drop-in', ref: x.ref, title: x.batches?.programs?.name ?? 'Drop-in class', sub: x.player_name ?? '', starts: x.starts_at,
      ends: new Date(new Date(x.starts_at).getTime() + (x.batches?.duration_min ?? 60) * 6e4).toISOString(), status: x.status, pay: x.payment_status, price: +x.price,
      canCancel: x.status !== 'cancelled' && new Date(x.starts_at).getTime() - Date.now() > twelve });
  return out.sort((a, b) => new Date(a.starts).getTime() - new Date(b.starts).getTime());
}
export type Wallet = { credit: number; classes: number; history: { at: string; what: string; money?: number; classes?: number }[] };
export async function wallet(): Promise<Wallet> {
  const { data, error } = await supabase.rpc('my_wallet');
  if (error) throw error;
  const w = (data ?? {}) as any;
  return { credit: +(w.credit ?? 0), classes: +(w.classes ?? 0), history: w.history ?? [] };
}
export async function redeemGift(code: string) {
  const { data, error } = await supabase.rpc('redeem_gift', { p_code: code });
  if (error) {
    const m = error.message;
    throw new Error(/not_found|invalid/.test(m) ? "We couldn't find that gift card code." : /redeemed|used/.test(m) ? 'That gift card has already been used.' : errorText(error));
  }
  return data as { amount: number };
}
export type Progress = { player_id: string; player: string; programs: string[] | null; notes: { at: string; coach: string; ratings: Record<string, number>; note: string }[] };
export async function myProgress(): Promise<Progress[]> {
  const { data, error } = await supabase.rpc('my_progress');
  if (error) throw error;
  return (data ?? []) as Progress[];
}

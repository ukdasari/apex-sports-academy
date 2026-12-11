import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { ContactFields, Done, Step, useContact } from '@/components/flow';
import { Button, C, Chip, Loading, Note, Row, Segmented, T } from '@/components/ui';
import { courtGrid, dayLabel, fmtH, freeTimes, iso, money, nextDays, RATE, SPORTS, submitFlow, unitOf, type GridRow, type Sport } from '@/lib/api';
import { payFor } from '@/lib/pay';

const DURS = [1, 1.5, 2];

export default function Book() {
  const p = useLocalSearchParams<{ sport?: string; date?: string; time?: string; court?: string; cname?: string }>();
  const [sport, setSport] = useState<Sport>((SPORTS as string[]).includes(p.sport ?? '') ? (p.sport as Sport) : 'Badminton');
  const [date, setDate] = useState(p.date ?? iso(new Date()));
  const [time, setTime] = useState<number | null>(p.time ? +p.time : null);
  const [court, setCourt] = useState<{ id: number; name: string } | null>(p.court ? { id: +p.court, name: p.cname ?? '' } : null);
  const [dur, setDur] = useState<number | null>(null);
  const [grid, setGrid] = useState<Record<string, GridRow[] | 'err'>>({});
  const gkey = sport + '|' + date;
  const rows = grid[gkey] ?? null;
  const reload = (k: string, sp: Sport, d: string) => courtGrid(sp, d).then((r) => setGrid((g) => ({ ...g, [k]: r }))).catch(() => setGrid((g) => ({ ...g, [k]: 'err' })));
  const [pay, setPay] = useState<'now' | 'desk'>('now');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<{ ref: string; court?: string; note?: string; tone?: 'ok' | 'info' | 'error' } | null>(null);
  const { c, setC, valid, signedIn } = useContact();

  useEffect(() => {
    if (!grid[gkey]) reload(gkey, sport, date);
  }, [gkey]); // eslint-disable-line react-hooks/exhaustive-deps

  const times = useMemo(() => (rows && rows !== 'err' ? freeTimes(rows, date) : []), [rows, date]);
  const freeAt = times.find((t) => t.h === time)?.free ?? [];
  // A duration fits if the chosen court is free for every hour it covers (server re-checks and moves you if needed).
  const fits = (d: number) => {
    if (time == null || !rows || rows === 'err') return false;
    const cid = court?.id ?? freeAt[0]?.court_id;
    for (let h = Math.floor(time); h < time + d; h++) {
      const r = rows.find((x) => x.court_id === cid && x.start_hour === h);
      if (!r || r.booked) return false;
    }
    return true;
  };
  const price = dur ? RATE[sport] * dur : null;

  const pickSport = (s: Sport) => { setSport(s); setTime(null); setCourt(null); setDur(null); };
  const pickDate = (d: string) => { setDate(d); setTime(null); setCourt(null); setDur(null); };

  async function confirm() {
    if (time == null || !dur) return;
    setBusy(true);
    setErr('');
    try {
      const r = await submitFlow('book', { sport, date, time, dur, court: court?.id, name: c.name, email: c.email, phone: c.phone, sms: c.sms, agree: c.agree });
      let note = r.preferred_taken ? `Your first-choice court was just taken, so you have ${r.court}. ` : '';
      let tone: 'ok' | 'info' | 'error' = 'ok';
      if (pay === 'now' && (r.price ?? 0) > 0) {
        const pr = await payFor(r.ref, c.email, signedIn);
        if (pr.state === 'paid') note += pr.credit ? `Paid ${money(pr.credit)} with your account credit.` : 'Paid. Your receipt is on its way by email.';
        else if (pr.state === 'pending') { note += "Payment isn't finished yet. You can pay from My bookings or at the front desk."; tone = 'info'; }
        else { note += 'Online payment isn\'t available right now. Please pay at the front desk.'; tone = 'info'; }
      } else if ((r.price ?? 0) > 0) { note += `Pay ${money(r.price!)} at the front desk when you arrive.`; tone = 'info'; }
      setDone({ ref: r.ref, court: r.court, note: note.trim(), tone });
    } catch (e: any) {
      setErr(e.message);
      if (/booked|passed/.test(e.message)) { setTime(null); setCourt(null); reload(gkey, sport, date); }
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <Done title={`${sport} · ${dayLabel(date)} · ${fmtH(time!)}`} refCode={done.ref}
        lines={[`${done.court ?? court?.name ?? ''} · ${dur} hr${dur === 1 ? '' : 's'}`, 'Free cancellation up to 12 hours before.']} payNote={done.note} payTone={done.tone} />
    );

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentInsetAdjustmentBehavior="automatic">
      <Segmented value={sport} options={SPORTS} onChange={pickSport} />

      <Step n={1} title="Day" done={!!date}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {nextDays(14).map((d) => {
            const ds = iso(d);
            return <Chip key={ds} label={String(d.getDate())} sub={d.toLocaleDateString('en-US', { weekday: 'short', month: 'short' })} on={ds === date} onPress={() => pickDate(ds)} style={{ minWidth: 64, alignItems: 'center' }} />;
          })}
        </ScrollView>
      </Step>

      <Step n={2} title="Start time" done={time != null}>
        {rows === null ? <Loading label="Checking courts…" />
          : rows === 'err' ? <Note tone="error">We couldn't load times. Check your connection and try again.</Note>
          : !times.length ? <Note>No free {unitOf(sport)}s that day. Try another day.</Note>
          : (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {times.map((t) => (
                <Chip key={t.h} label={fmtH(t.h).replace(' ', '')} sub={`${t.free.length} free`} on={t.h === time}
                  onPress={() => { setTime(t.h); setCourt({ id: t.free[0].court_id, name: t.free[0].court_name }); setDur(null); }} style={{ width: '23%', flexGrow: 1 }} />
              ))}
            </View>
          )}
        {time != null && freeAt.length > 1 ? (
          <View style={{ marginTop: 12 }}>
            <T mute size={14}>{unitOf(sport) === 'table' ? 'Table' : 'Court'} (optional)</T>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginTop: 6 }}>
              {freeAt.map((f) => (
                <Chip key={f.court_id} label={f.court_name.replace(/^(Badminton|Pickleball) court |^Table /, '#')} on={court?.id === f.court_id}
                  onPress={() => { setCourt({ id: f.court_id, name: f.court_name }); setDur(null); }} />
              ))}
            </ScrollView>
          </View>
        ) : null}
      </Step>

      {time != null ? (
        <Step n={3} title="How long?" done={!!dur}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {DURS.map((d) => (
              <Chip key={d} label={`${d} hr${d === 1 ? '' : 's'}`} sub={money(RATE[sport] * d)} on={dur === d} disabled={!fits(d)} onPress={() => setDur(d)} style={{ flex: 1 }} />
            ))}
          </View>
        </Step>
      ) : null}

      {dur ? (
        <>
          <Step n={4} title="Your details" done={valid}>
            <ContactFields c={c} setC={setC} signedIn={signedIn} />
          </Step>
          <Step n={5} title="Review and pay">
            <Row label="Sport" value={sport} />
            <Row label="When" value={`${dayLabel(date)} · ${fmtH(time!)}`} />
            <Row label={unitOf(sport) === 'table' ? 'Table' : 'Court'} value={court?.name ?? 'Any free'} />
            <Row label="Length" value={`${dur} hr${dur === 1 ? '' : 's'}`} />
            <Row label="Total" value={money(price!)} />
            <T mute size={13.5} style={{ marginTop: 6 }}>Members get 20% off, applied automatically. Free cancellation up to 12 hours before.</T>
            <View style={{ marginTop: 14 }}>
              <Segmented value={pay === 'now' ? 'Pay now' : 'Pay at the desk'} options={['Pay now', 'Pay at the desk'] as const} onChange={(v) => setPay(v === 'Pay now' ? 'now' : 'desk')} />
            </View>
            {err ? <Note tone="error">{err}</Note> : null}
            <Button title={pay === 'now' ? `Book and pay ${money(price!)}` : 'Book now'} onPress={confirm} busy={busy} disabled={!valid} style={{ marginTop: 14 }} />
            {!valid ? <T mute size={13.5} style={{ marginTop: 8, color: C.mute }}>Add your name, email and a 10-digit mobile number to continue.</T> : null}
          </Step>
        </>
      ) : null}
    </ScrollView>
  );
}

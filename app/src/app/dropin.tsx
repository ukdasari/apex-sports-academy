import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';

import { ContactFields, Done, Step, useContact } from '@/components/flow';
import { Button, Card, Chip, Field, Loading, Note, Segmented, T } from '@/components/ui';
import { dayLabel, fmtH, iso, money, nextDays, programs, SPORTS, submitFlow, wallet, type Program, type Sport } from '@/lib/api';
import { payFor } from '@/lib/pay';

const FEE = 25;

export default function DropIn() {
  const p = useLocalSearchParams<{ batch?: string }>();
  const [list, setList] = useState<Program[] | null | 'err'>(null);
  const [sport, setSport] = useState<Sport>('Badminton');
  const [batch, setBatch] = useState<Program | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [playerIn, setPlayer] = useState<string | null>(null);
  const [credits, setCredits] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<{ ref: string; note: string; tone: 'ok' | 'info' } | null>(null);
  const { c, setC, valid, signedIn } = useContact();

  useEffect(() => {
    programs().then((l) => {
      setList(l);
      const pre = l.find((x) => x.id === p.batch);
      if (pre) { setSport(pre.sport); setBatch(pre); }
    }).catch(() => setList('err'));
  }, [p.batch]);
  useEffect(() => { if (signedIn) wallet().then((w) => setCredits(w.classes)).catch(() => {}); }, [signedIn]);
  const player = playerIn ?? c.name;

  const days = batch ? nextDays(14).filter((d) => batch.days.includes(d.toLocaleDateString('en-US', { weekday: 'short' }))) : [];
  const useCredit = credits >= 1;

  async function send() {
    setBusy(true);
    setErr('');
    try {
      const r = await submitFlow('dropin', { batch: batch!.id, date, player, name: c.name, email: c.email, phone: c.phone, sms: c.sms, agree: c.agree, use_credit: useCredit });
      if (r.used_credit) return setDone({ ref: r.ref, note: 'Paid with 1 class credit.', tone: 'ok' });
      const pr = await payFor(r.ref, c.email, signedIn);
      setDone({ ref: r.ref, tone: pr.state === 'paid' ? 'ok' : 'info',
        note: pr.state === 'paid' ? 'Paid. Your receipt is on its way by email.' : `Pay ${money(FEE)} from My bookings or at the front desk.` });
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (done) return <Done title={`${batch!.name} · ${dayLabel(date!)} · ${fmtH(batch!.h)}`} refCode={done.ref} lines={[`Player: ${player}`]} payNote={done.note} payTone={done.tone} />;

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentInsetAdjustmentBehavior="automatic">
      <T mute>Join a single class without signing up for the month. {money(FEE)} per class, or 1 class-pack credit.</T>
      {useCredit ? <Note tone="ok">You have {credits} class credit{credits === 1 ? '' : 's'}. This drop-in will use one.</Note> : null}
      <View style={{ marginTop: 14 }}><Segmented value={sport} options={SPORTS} onChange={(s) => { setSport(s); setBatch(null); setDate(null); }} /></View>

      <Step n={1} title="Class" done={!!batch}>
        {list === null ? <Loading /> : list === 'err' ? <Note tone="error">We couldn't load classes. Check your connection.</Note> : (
          <View style={{ gap: 8 }}>
            {list.filter((x) => x.sport === sport).map((x) => (
              <Card key={x.id} onPress={() => { setBatch(x); setDate(null); }} style={batch?.id === x.id ? { borderColor: '#0f5a46', borderWidth: 2, backgroundColor: '#e8f2ed' } : undefined}>
                <T bold>{x.name}</T>
                <T mute size={14}>{x.age} · {x.level} · {x.days.join(', ')} at {fmtH(x.h)}</T>
              </Card>
            ))}
          </View>
        )}
      </Step>

      {batch ? (
        <Step n={2} title="Day" done={!!date}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {days.map((d) => {
              const ds = iso(d);
              return <Chip key={ds} label={String(d.getDate())} sub={d.toLocaleDateString('en-US', { weekday: 'short', month: 'short' })} on={ds === date} onPress={() => setDate(ds)} style={{ minWidth: 64, alignItems: 'center' }} />;
            })}
          </ScrollView>
        </Step>
      ) : null}

      {date ? (
        <Step n={3} title="Who's playing?">
          <Field label="Player's name" value={player} onChangeText={setPlayer} autoCapitalize="words" />
          <ContactFields c={c} setC={setC} signedIn={signedIn} />
          {err ? <Note tone="error">{err}</Note> : null}
          <Button title={useCredit ? 'Book with 1 credit' : `Book and pay ${money(FEE)}`} onPress={send} busy={busy} disabled={!valid || player.trim().length < 2} />
        </Step>
      ) : null}
    </ScrollView>
  );
}

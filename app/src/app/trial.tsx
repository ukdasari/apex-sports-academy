import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';

import { ContactFields, Done, Step, useContact } from '@/components/flow';
import { Button, Chip, Field, Note, Segmented, T } from '@/components/ui';
import { dayLabel, fmtH, iso, nextDays, SPORTS, submitFlow, type Sport } from '@/lib/api';

const HOURS = { Junior: [10, 16.5, 17.5], Adult: [10, 18.5, 19.5] } as const;

export default function Trial() {
  const p = useLocalSearchParams<{ sport?: string }>();
  const [sport, setSport] = useState<Sport>((SPORTS as string[]).includes(p.sport ?? '') ? (p.sport as Sport) : 'Badminton');
  const [who, setWho] = useState<'Junior' | 'Adult' | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [time, setTime] = useState<number | null>(null);
  const [player, setPlayer] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ref, setRef] = useState<string | null>(null);
  const { c, setC, valid, signedIn } = useContact();

  const now = new Date();
  const hours = who && date ? HOURS[who].filter((h) => date !== iso(now) || h > now.getHours() + now.getMinutes() / 60 + 0.5) : [];
  const ok = valid && (who === 'Adult' || player.trim().length > 1);

  async function send() {
    setBusy(true);
    setErr('');
    try {
      const r = await submitFlow('trial', { sport, who, date, time, player: who === 'Junior' ? player : '', notes, name: c.name, email: c.email, phone: c.phone, sms: c.sms, agree: c.agree });
      setRef(r.ref);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  if (ref)
    return <Done title={`Free ${sport} class · ${dayLabel(date!)} · ${fmtH(time!)}`} refCode={ref}
      lines={['Arrive 10 minutes early in court shoes. We provide the equipment.', 'The coach will recommend a program after class.']} />;

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentInsetAdjustmentBehavior="automatic">
      <T mute>One free class per person, any sport, any level. Equipment is provided.</T>
      <View style={{ marginTop: 14 }}><Segmented value={sport} options={SPORTS} onChange={setSport} /></View>

      <Step n={1} title="Who is it for?" done={!!who}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Chip label="My child" sub="Ages 6–17" on={who === 'Junior'} onPress={() => { setWho('Junior'); setTime(null); }} style={{ flex: 1 }} />
          <Chip label="Me" sub="Ages 18+" on={who === 'Adult'} onPress={() => { setWho('Adult'); setTime(null); }} style={{ flex: 1 }} />
        </View>
      </Step>

      {who ? (
        <Step n={2} title="Day and time" done={time != null}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {nextDays(10).map((d) => {
              const ds = iso(d);
              return <Chip key={ds} label={String(d.getDate())} sub={d.toLocaleDateString('en-US', { weekday: 'short', month: 'short' })} on={ds === date} onPress={() => { setDate(ds); setTime(null); }} style={{ minWidth: 64, alignItems: 'center' }} />;
            })}
          </ScrollView>
          {date ? (
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              {hours.length ? hours.map((h) => <Chip key={h} label={fmtH(h).replace(' ', '')} on={time === h} onPress={() => setTime(h)} style={{ flex: 1 }} />)
                : <Note>No classes left that day. Pick another day.</Note>}
            </View>
          ) : null}
        </Step>
      ) : null}

      {time != null ? (
        <Step n={3} title="Your details" done={ok}>
          {who === 'Junior' ? <Field label="Child's name" value={player} onChangeText={setPlayer} autoCapitalize="words" /> : null}
          <ContactFields c={c} setC={setC} signedIn={signedIn} />
          <Field label="Anything the coach should know? (optional)" value={notes} onChangeText={setNotes} multiline style={{ minHeight: 80, textAlignVertical: 'top', paddingTop: 12 }} />
          {err ? <Note tone="error">{err}</Note> : null}
          <Button title="Book my free class" onPress={send} busy={busy} disabled={!ok} style={{ marginTop: 6 }} />
        </Step>
      ) : null}
    </ScrollView>
  );
}

import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { boardDate, courtGrid, dayLabel, fmtH, freeTimes, iso, SPORTS, unitOf, type GridRow, type Sport } from '../lib/api';

import { C, F, Segmented, T, tap } from './ui';

/** "Courts free today": next open start times; one tap opens booking with sport, day, time and court filled in. */
export function LiveBoard({ initial = 'Badminton' }: { initial?: Sport }) {
  const [sport, setSport] = useState<Sport>(initial);
  const [rows, setRows] = useState<Record<string, GridRow[] | 'err'>>({});
  const date = boardDate();
  const k = sport + '|' + date;
  useEffect(() => {
    if (rows[k]) return;
    courtGrid(sport, date).then((r) => setRows((m) => ({ ...m, [k]: r }))).catch(() => setRows((m) => ({ ...m, [k]: 'err' })));
  }, [k]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = rows[k];
  const times = data && data !== 'err' ? freeTimes(data, date).slice(0, 8) : [];
  const today = date === iso(new Date());
  return (
    <View style={s.board}>
      <View style={s.top}>
        <Text style={s.h}>{today ? 'Courts free today' : 'Courts free tomorrow'}</Text>
        <T mute size={13.5}>{dayLabel(date)}</T>
      </View>
      <Segmented value={sport} options={SPORTS} onChange={setSport} />
      <View style={s.grid}>
        {!data ? <T mute size={14} style={{ padding: 8 }}>Checking courts…</T>
          : data === 'err' ? <T mute size={14} style={{ padding: 8 }}>Couldn't load times. Pull down to refresh, or book from the Book tab.</T>
          : !times.length ? <T mute size={14} style={{ padding: 8 }}>Fully booked {today ? 'for the rest of today' : 'tomorrow'}. Try another day.</T>
          : times.map(({ h, free }) => (
              <Pressable key={h} accessibilityRole="button" accessibilityLabel={`${fmtH(h)}, ${free.length} ${unitOf(sport)}s free. Book.`}
                onPress={() => { tap(); router.push({ pathname: '/book', params: { sport, date, time: String(h), court: String(free[0].court_id), cname: free[0].court_name } }); }}
                style={({ pressed }) => [s.slot, pressed && { backgroundColor: C.mint, borderColor: C.green }]}>
                <Text style={s.slotT}>{fmtH(h).replace(' ', '')}</Text>
                <Text style={s.slotS}>{free.length} free</Text>
              </Pressable>
            ))}
      </View>
      <Pressable onPress={() => router.push({ pathname: '/book', params: { sport } })} accessibilityRole="link" hitSlop={8}>
        <Text style={s.more}>Pick another day or time</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  board: { backgroundColor: C.white, borderRadius: 12, padding: 16, gap: 12, shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 22, shadowOffset: { width: 0, height: 10 }, elevation: 6 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: 6 },
  h: { fontFamily: F.heavy, fontSize: 22, color: C.ink },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, minHeight: 64 },
  slot: { width: '23%', flexGrow: 1, borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingVertical: 9, paddingHorizontal: 9 },
  slotT: { fontFamily: F.display, fontSize: 22, color: C.ink },
  slotS: { fontFamily: F.reg, fontSize: 12.5, color: C.mute },
  more: { fontFamily: F.semi, fontSize: 14.5, color: C.green, textDecorationLine: 'underline' },
});

import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChevronIcon, QrIcon } from '../../components/icons';
import { LiveBoard } from '../../components/live-board';
import { Badge, C, Card, Display, F, H2, T, tap } from '../../components/ui';
import { myItems, relative, when, type Sport } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { PHOTOS } from '../../lib/photos';
import { syncReminders } from '../../lib/reminders';
import { useData } from '../../lib/use-data';

const greet = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

const SPORT_CARDS: { k: Sport; img: string; c: string }[] = [
  { k: 'Badminton', img: PHOTOS.badminton, c: '16 courts' },
  { k: 'Pickleball', img: PHOTOS.pickleball, c: '6 indoor courts' },
  { k: 'Table tennis', img: PHOTOS.tabletennis, c: '10 tables' },
];

export default function Home() {
  const ins = useSafeAreaInsets();
  const { session, name } = useAuth();
  const [boardKey, setBoardKey] = useState(0);
  const [now] = useState(() => Date.now());
  const mine = useData(async () => {
    const it = await myItems();
    syncReminders(it).catch(() => {});
    return it;
  });
  const next = (mine.data ?? []).find((x) => x.status !== 'cancelled' && new Date(x.ends).getTime() > now);
  const first = name.split(' ')[0];

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.white }} contentContainerStyle={{ paddingBottom: 28 }}
      refreshControl={<RefreshControl refreshing={mine.loading} onRefresh={() => { setBoardKey((k) => k + 1); mine.refresh(); }} tintColor={C.white} />}>
      <View style={s.hero}>
        <Image source={PHOTOS.hero} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={{ left: '68%', top: '30%' }} transition={250} accessibilityIgnoresInvertColors />
        <LinearGradient colors={['#06100c99', '#06100cd0', '#06100cf5']} locations={[0, 0.55, 1]} style={StyleSheet.absoluteFill} />
        <View style={{ paddingTop: ins.top + 18, paddingHorizontal: 20, paddingBottom: 96 }}>
          <Text style={s.hello}>{session ? `${greet()}${first ? ', ' + first : ''}` : 'Apex Sports Academy · Frisco'}</Text>
          <Display color={C.white} size={52}>Badminton.</Display>
          <Display color={C.gold} size={52}>Pickleball.</Display>
          <Display color={C.white} size={52}>Table tennis.</Display>
        </View>
      </View>

      <View style={{ paddingHorizontal: 16, marginTop: -78 }}>
        <LiveBoard key={boardKey} />
      </View>

      <View style={{ paddingHorizontal: 20 }}>
        {session && next ? (
          <>
            <H2>Up next</H2>
            <Card onPress={() => router.push(`/booking/${next.ref}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <View style={s.when}><Text style={s.whenT}>{relative(next.starts)}</Text></View>
              <View style={{ flex: 1, gap: 2 }}>
                <T bold>{next.title}</T>
                <T mute size={14}>{when(next.starts)}{next.sub ? ' · ' + next.sub : ''}</T>
                {next.pay === 'pending' && next.price > 0 ? <Badge text="payment due" tone="wait" /> : null}
              </View>
              <View style={s.qr}><QrIcon color={C.green} /></View>
            </Card>
          </>
        ) : null}

        <H2>What would you like to do?</H2>
        <View style={s.actions}>
          {[
            ['Try a free class', 'Any sport, all levels', () => router.push('/trial')],
            ['Drop into a class', '$25 or a class credit', () => router.push('/dropin')],
            ['Coaching programs', 'Juniors and adults', () => router.push('/classes')],
            [session ? 'My bookings' : 'Log in or join', session ? 'Passes and receipts' : 'Track bookings and credits', () => router.push(session ? '/bookings' : '/login')],
          ].map(([t, sub, go]) => (
            <Card key={t as string} onPress={go as () => void} style={s.action}>
              <T bold size={15.5}>{t as string}</T>
              <T mute size={13}>{sub as string}</T>
            </Card>
          ))}
        </View>

        <H2>Three sports, one roof</H2>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }} snapToInterval={232} decelerationRate="fast">
        {SPORT_CARDS.map((x) => (
          <Pressable key={x.k} accessibilityRole="button" accessibilityLabel={`Book ${x.k}`} onPress={() => { tap(); router.push({ pathname: '/book', params: { sport: x.k } }); }} style={s.sport}>
            <Image source={x.img} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
            <LinearGradient colors={['#0000', '#000000c8']} locations={[0.4, 1]} style={StyleSheet.absoluteFill} />
            <View style={{ position: 'absolute', left: 14, right: 14, bottom: 14 }}>
              <Text style={s.cnt}>{x.c}</Text>
              <Display color={C.white} size={34}>{x.k}</Display>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 }}>
                <Text style={{ fontFamily: F.semi, color: C.white, fontSize: 14 }}>Book a court</Text>
                <ChevronIcon color={C.white} size={14} />
              </View>
            </View>
          </Pressable>
        ))}
      </ScrollView>

      <View style={{ paddingHorizontal: 20 }}>
        <H2>Visit us</H2>
        <T>1234 Main Street, Frisco, TX 75034</T>
        <T mute size={14.5}>Mon–Fri 6 am–11 pm · Sat–Sun 7 am–10 pm · (214) 555-0123</T>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  hero: { backgroundColor: C.night, overflow: 'hidden' },
  hello: { fontFamily: F.semi, fontSize: 15, color: '#d9e9e1', marginBottom: 10 },
  when: { backgroundColor: C.green, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 12, width: 82 },
  whenT: { fontFamily: F.heavy, color: C.white, fontSize: 15, textAlign: 'center' },
  qr: { width: 40, height: 40, borderRadius: 8, backgroundColor: C.mint, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  action: { width: '48%', flexGrow: 1, minHeight: 84, gap: 2 },
  sport: { width: 220, height: 280, borderRadius: 12, overflow: 'hidden', backgroundColor: C.night },
  cnt: { fontFamily: F.bold, color: C.gold, fontSize: 13.5 },
});

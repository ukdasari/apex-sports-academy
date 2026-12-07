import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { ChevronIcon } from '../../components/icons';
import { SignInPrompt } from '../../components/signin-prompt';
import { Badge, Button, C, Card, F, Loading, Note, Segmented, T } from '../../components/ui';
import { money, myItems, timeOnly, type Item } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { syncReminders } from '../../lib/reminders';
import { useData } from '../../lib/use-data';

const TZ = 'America/Chicago';

export default function Bookings() {
  const { session } = useAuth();
  const [tab, setTab] = useState<'Upcoming' | 'Past'>('Upcoming');
  const [now] = useState(() => Date.now());
  const { data, error, loading, refresh } = useData(async () => {
    const it = await myItems();
    syncReminders(it).catch(() => {});
    return it;
  });
  if (!session) return <SignInPrompt title="Your bookings" text="Log in to see your courts, classes and check-in codes in one place. Bookings made on the website show up here too." />;

  const list = (data ?? []).filter((x) => (tab === 'Upcoming' ? new Date(x.ends).getTime() > now && x.status !== 'cancelled' : new Date(x.ends).getTime() <= now || x.status === 'cancelled'));
  if (tab === 'Past') list.reverse();

  return (
    <View style={{ flex: 1, backgroundColor: C.white }}>
      <View style={{ padding: 16, paddingBottom: 8 }}>
        <Segmented value={tab} options={['Upcoming', 'Past'] as const} onChange={setTab} />
      </View>
      {error ? <View style={{ paddingHorizontal: 16 }}><Note tone="error">{error}</Note></View> : null}
      <FlatList
        data={list}
        keyExtractor={(x) => x.ref}
        contentContainerStyle={{ padding: 16, gap: 10, flexGrow: 1 }}
        refreshControl={<RefreshControl refreshing={loading && !!data} onRefresh={refresh} tintColor={C.green} />}
        ListEmptyComponent={!data ? <Loading /> : (
          <View style={{ gap: 12, paddingTop: 20 }}>
            <T mute>{tab === 'Upcoming' ? 'Nothing booked yet.' : 'No past bookings.'}</T>
            {tab === 'Upcoming' ? <Button title="Book a court" onPress={() => router.push('/book')} /> : null}
          </View>
        )}
        renderItem={({ item }) => <BookingRow it={item} />}
      />
    </View>
  );
}

function BookingRow({ it }: { it: Item }) {
  const d = new Date(it.starts);
  return (
    <Card onPress={() => router.push(`/booking/${it.ref}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
      <View style={s.date}>
        <Text style={s.mon}>{d.toLocaleDateString('en-US', { month: 'short', timeZone: TZ })}</Text>
        <Text style={s.day}>{d.toLocaleDateString('en-US', { day: 'numeric', timeZone: TZ })}</Text>
        <Text style={s.mon}>{d.toLocaleDateString('en-US', { weekday: 'short', timeZone: TZ })}</Text>
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <T bold numberOfLines={1}>{it.title}</T>
        <T mute size={14} numberOfLines={1}>{timeOnly(it.starts)} – {timeOnly(it.ends)}{it.sub ? ' · ' + it.sub : ''}</T>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {it.status === 'cancelled' ? <Badge text="cancelled" /> : it.price > 0 ? <Badge text={it.pay === 'paid' ? `paid ${money(it.price)}` : 'payment due'} /> : <Badge text="free" />}
        </View>
      </View>
      <ChevronIcon color="#8a968f" />
    </Card>
  );
}

const s = StyleSheet.create({
  date: { width: 54, borderRadius: 8, backgroundColor: C.mint, alignItems: 'center', paddingVertical: 6 },
  mon: { fontFamily: F.semi, fontSize: 11.5, color: C.green },
  day: { fontFamily: F.display, fontSize: 26, color: C.ink, lineHeight: 28 },
});

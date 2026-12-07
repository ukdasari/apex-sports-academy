import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';

import { Badge, Button, C, Card, Display, H2, Loading, Note, Segmented, T } from '../../components/ui';
import { fmtH, money, programs, SPORTS, type Sport } from '../../lib/api';
import { PHOTOS } from '../../lib/photos';
import { useData } from '../../lib/use-data';

export default function Classes() {
  const [sport, setSport] = useState<Sport>('Badminton');
  const { data, error, loading, refresh } = useData(programs, false);
  const list = (data ?? []).filter((p) => p.sport === sport);
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.white }} contentContainerStyle={{ paddingBottom: 32 }}
      refreshControl={<RefreshControl refreshing={loading && !!data} onRefresh={refresh} tintColor={C.green} />}>
      <View style={s.band}>
        <Image source={PHOTOS.juniors} style={StyleSheet.absoluteFill} contentFit="cover" contentPosition={{ left: '30%', top: '45%' }} transition={200} />
        <LinearGradient colors={['#06100c33', '#06100ce0']} style={StyleSheet.absoluteFill} />
        <View style={{ padding: 20, gap: 6 }}>
          <Display color={C.white} size={44}>Junior academy</Display>
          <T style={{ color: '#e4ece8' }}>Ages 6 to 17. Small groups by level, and coaches who track every player's progress.</T>
          <Button title="Book a free class" onPress={() => router.push({ pathname: '/trial', params: { sport } })} style={{ marginTop: 8, alignSelf: 'flex-start' }} />
        </View>
      </View>
      <View style={{ paddingHorizontal: 16 }}>
        <View style={{ marginTop: 16 }}><Segmented value={sport} options={SPORTS} onChange={setSport} /></View>
        <H2>{sport} programs</H2>
        {error ? <Note tone="error">{error}</Note> : null}
        {!data ? <Loading /> : !list.length ? <T mute>No {sport.toLowerCase()} programs right now.</T> : (
          <View style={{ gap: 10 }}>
            {list.map((p) => (
              <Card key={p.id} style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                  <T bold style={{ flex: 1 }}>{p.name}</T>
                  <T bold>{money(p.price)}/mo</T>
                </View>
                <T mute size={14}>{p.age} · {p.level} · {p.days.join(', ')} at {fmtH(p.h)}</T>
                {p.desc ? <T size={14.5}>{p.desc}</T> : null}
                {p.left != null ? <Badge text={p.left > 0 ? `${p.left} spot${p.left === 1 ? '' : 's'} left` : 'full'} tone={p.left > 0 ? (p.left <= 3 ? 'wait' : 'ok') : 'off'} /> : null}
                <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                  <Button small title="Drop in" kind="ghost" onPress={() => router.push({ pathname: '/dropin', params: { batch: p.id } })} style={{ flex: 1 }} />
                  <Button small title="Free trial" kind="green" onPress={() => router.push({ pathname: '/trial', params: { sport: p.sport } })} style={{ flex: 1 }} />
                </View>
              </Card>
            ))}
          </View>
        )}
        <T mute size={13.5} style={{ marginTop: 14 }}>Monthly enrollment is done at the front desk or on the website after a free class.</T>
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({ band: { minHeight: 300, justifyContent: 'flex-end', backgroundColor: C.night, overflow: 'hidden' } });

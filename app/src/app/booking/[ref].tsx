import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Platform, ScrollView, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { Badge, Button, C, Display, Loading, Note, Row, T } from '@/components/ui';
import { cancelRef, money, myItems, timeOnly, when } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { payFor } from '@/lib/pay';
import { useData } from '@/lib/use-data';

const gcal = (title: string, s: string, e: string) => {
  const f = (d: string) => new Date(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(title + ' · Apex Sports Academy')}&dates=${f(s)}/${f(e)}&location=${encodeURIComponent('Apex Sports Academy, 1234 Main Street, Frisco, TX 75034')}`;
};

export default function BookingDetail() {
  const { ref } = useLocalSearchParams<{ ref: string }>();
  const { email } = useAuth();
  const { data, loading, refresh } = useData(myItems);
  const [busy, setBusy] = useState<'' | 'pay' | 'cancel'>('');
  const [msg, setMsg] = useState<{ t: string; tone: 'ok' | 'info' | 'error' } | null>(null);
  const [now] = useState(() => Date.now());
  const it = data?.find((x) => x.ref === ref);

  if (!data && loading) return <Loading />;
  if (!it) return <View style={{ padding: 20 }}><Note>We couldn't find booking {ref} on this account.</Note></View>;

  const upcoming = new Date(it.ends).getTime() > now && it.status !== 'cancelled';
  const unpaid = it.pay === 'pending' && it.price > 0 && it.status !== 'cancelled';

  async function pay() {
    setBusy('pay');
    const r = await payFor(it!.ref, email, true);
    setMsg(r.state === 'paid' ? { t: 'Paid. Thank you!', tone: 'ok' } : r.state === 'pending' ? { t: 'Payment not finished. You can try again or pay at the desk.', tone: 'info' } : { t: 'Online payment isn\'t available right now.', tone: 'error' });
    setBusy('');
    refresh();
  }
  function cancel() {
    const go = async () => {
      setBusy('cancel');
      try {
        const d = await cancelRef(it!.ref);
        setMsg({ tone: 'ok', t: d.refunded && d.refunded > 0 ? `Cancelled. ${money(d.refunded)} refunded to your ${(d.how ?? []).join(' and ') || 'card'}.` : (d.how ?? []).includes('class credit') ? 'Cancelled. Your class credit is back in your wallet.' : 'Cancelled.' });
        refresh();
      } catch (e: any) {
        setMsg({ tone: 'error', t: e.code === 'too_late' ? e.message : 'We couldn\'t cancel this. Please call (214) 555-0123.' });
      } finally {
        setBusy('');
      }
    };
    if (Platform.OS === 'web') return go();
    Alert.alert('Cancel this booking?', it!.price > 0 && it!.pay === 'paid' ? 'You\'ll get a refund under our cancellation policy.' : undefined, [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Cancel booking', style: 'destructive', onPress: go },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48, gap: 4 }} contentInsetAdjustmentBehavior="automatic">
      <Stack.Screen options={{ title: it.kind }} />
      <Display size={36}>{it.title}</Display>
      <T mute>{when(it.starts)} – {timeOnly(it.ends)}</T>
      <View style={{ flexDirection: 'row', gap: 6, marginTop: 6 }}>
        <Badge text={it.status} />
        {it.price > 0 ? <Badge text={it.pay === 'paid' ? 'paid' : it.pay === 'pending' ? 'payment due' : it.pay} /> : <Badge text="free" />}
      </View>
      {msg ? <Note tone={msg.tone}>{msg.t}</Note> : null}

      {upcoming ? (
        <View style={{ alignItems: 'center', marginVertical: 18, gap: 6 }}>
          <View style={{ padding: 14, borderRadius: 12, borderWidth: 1, borderColor: C.line }}>
            <QRCode value={it.ref} size={200} color={C.ink} backgroundColor={C.white} />
          </View>
          <T mute size={14}>Check-in code · show it at the front desk</T>
        </View>
      ) : null}

      <Row label="Reference" value={it.ref} />
      {it.sub ? <Row label={it.kind === 'Court' ? 'Court' : 'Details'} value={it.sub} /> : null}
      <Row label="Price" value={it.price > 0 ? money(it.price) : 'Free'} />

      <View style={{ gap: 10, marginTop: 18 }}>
        {unpaid ? <Button title={`Pay ${money(it.price)} now`} onPress={pay} busy={busy === 'pay'} /> : null}
        {upcoming ? <Button title="Add to Google Calendar" kind="ghost" onPress={() => Linking.openURL(gcal(it.title, it.starts, it.ends))} /> : null}
        {upcoming && it.kind === 'Court' ? <Button title="Book another court" kind="ghost" onPress={() => router.push('/book')} /> : null}
        {it.canCancel ? <Button title="Cancel booking" kind="danger" onPress={cancel} busy={busy === 'cancel'} />
          : upcoming && it.kind !== 'Trial class' ? <T mute size={13.5}>Less than 12 hours to go. Call (214) 555-0123 to make changes.</T> : null}
      </View>
    </ScrollView>
  );
}

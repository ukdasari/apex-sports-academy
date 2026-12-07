import { Linking, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useState } from 'react';

import { SignInPrompt } from '../../components/signin-prompt';
import { Button, C, F, Field, H2, Loading, Note, T } from '../../components/ui';
import { money, redeemGift, wallet } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { SITE } from '../../lib/supabase';
import { useData } from '../../lib/use-data';

export default function WalletScreen() {
  const { session } = useAuth();
  const { data, error, loading, refresh } = useData(wallet);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: string; tone: 'ok' | 'error' } | null>(null);
  if (!session) return <SignInPrompt title="Your wallet" text="Account credit, class-pack credits and gift cards live here once you log in." />;

  async function redeem() {
    setBusy(true);
    setMsg(null);
    try {
      const r = await redeemGift(code);
      setMsg({ tone: 'ok', t: `${money(+r.amount)} added to your account credit.` });
      setCode('');
      refresh();
    } catch (e: any) {
      setMsg({ tone: 'error', t: e.message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.white }} contentContainerStyle={{ padding: 16, paddingBottom: 36 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
      refreshControl={<RefreshControl refreshing={loading && !!data} onRefresh={refresh} tintColor={C.green} />}>
      {error ? <Note tone="error">{error}</Note> : null}
      {!data ? <Loading /> : (
        <>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={[s.tile, { backgroundColor: C.green }]}>
              <Text style={s.lbl}>Account credit</Text>
              <Text style={s.big}>{money(data.credit)}</Text>
              <Text style={s.small}>Used first when you pay</Text>
            </View>
            <View style={[s.tile, { backgroundColor: C.night }]}>
              <Text style={s.lbl}>Class credits</Text>
              <Text style={s.big}>{data.classes}</Text>
              <Text style={s.small}>1 credit = 1 drop-in</Text>
            </View>
          </View>

          <H2>Redeem a gift card</H2>
          <Field label="Gift card code" value={code} onChangeText={setCode} autoCapitalize="characters" placeholder="APXG-XXXX-XXXX" autoCorrect={false} />
          {msg ? <Note tone={msg.tone}>{msg.t}</Note> : null}
          <Button title="Redeem" kind="green" onPress={redeem} busy={busy} disabled={code.replace(/\W/g, '').length < 8} />

          <H2>Buy</H2>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Button small kind="ghost" title="Class packs" onPress={() => Linking.openURL(SITE + '/#shop')} style={{ flex: 1 }} />
            <Button small kind="ghost" title="Gift cards" onPress={() => Linking.openURL(SITE + '/#shop')} style={{ flex: 1 }} />
          </View>

          <H2>History</H2>
          {!data.history.length ? <T mute>No credit activity yet.</T> : data.history.slice(0, 30).map((h, i) => (
            <View key={i} style={s.hist}>
              <View style={{ flex: 1 }}>
                <T size={15}>{h.what}</T>
                <T mute size={13}>{new Date(h.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</T>
              </View>
              <T bold size={15} style={{ color: (h.money ?? h.classes ?? 0) >= 0 ? C.ok : C.ink }}>
                {h.money != null ? `${+h.money >= 0 ? '+' : '−'}${money(Math.abs(+h.money))}` : `${+(h.classes ?? 0) >= 0 ? '+' : '−'}${Math.abs(+(h.classes ?? 0))} class`}
              </T>
            </View>
          ))}
        </>
      )}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  tile: { flex: 1, borderRadius: 12, padding: 16, minHeight: 130, justifyContent: 'space-between' },
  lbl: { fontFamily: F.semi, color: '#d9e9e1', fontSize: 14 },
  big: { fontFamily: F.display, color: C.white, fontSize: 44 },
  small: { fontFamily: F.reg, color: '#b9cdc4', fontSize: 12.5 },
  hist: { flexDirection: 'row', gap: 10, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line, alignItems: 'center' },
});

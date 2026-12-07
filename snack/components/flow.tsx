import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';

import { useAuth } from '../lib/auth';

import { Button, C, Display, F, Field, Note, T } from './ui';

export type Contact = { name: string; email: string; phone: string; sms: boolean };
export function useContact() {
  const { session, name, email } = useAuth();
  const phone = (session?.user?.user_metadata as any)?.phone ?? '';
  const [o, setO] = useState<Partial<Contact>>({});
  const c: Contact = { name: o.name ?? name, email: o.email ?? email, phone: o.phone ?? phone, sms: o.sms ?? true };
  const setC = (f: (x: Contact) => Contact) => setO(f(c));
  const valid = c.name.trim().length > 1 && /^\S+@\S+\.\S+$/.test(c.email.trim()) && c.phone.replace(/\D/g, '').length >= 10;
  return { c, setC, valid, signedIn: !!session };
}

export function ContactFields({ c, setC, signedIn }: { c: Contact; setC: (f: (x: Contact) => Contact) => void; signedIn: boolean }) {
  const set = (k: keyof Contact) => (v: string) => setC((x) => ({ ...x, [k]: v }));
  return (
    <View>
      <Field label="Full name" value={c.name} onChangeText={set('name')} autoComplete="name" textContentType="name" />
      <Field label="Email" value={c.email} onChangeText={set('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" editable={!signedIn} />
      <Field label="Mobile number" value={c.phone} onChangeText={set('phone')} keyboardType="phone-pad" autoComplete="tel" textContentType="telephoneNumber" />
      <View style={s.sw}>
        <T size={15} style={{ flex: 1 }}>Text me reminders</T>
        <Switch value={c.sms} onValueChange={(v) => setC((x) => ({ ...x, sms: v }))} trackColor={{ true: C.green, false: C.line }} thumbColor={C.white} />
      </View>
    </View>
  );
}

export function Step({ n, title, children, done }: { n: number; title: string; children: React.ReactNode; done?: boolean }) {
  return (
    <View style={{ marginTop: 22 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <View style={[s.num, done && { backgroundColor: C.green }]}><Text style={[s.numT, done && { color: C.white }]}>{n}</Text></View>
        <Text style={{ fontFamily: F.heavy, fontSize: 21, color: C.ink }}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

export function Done({ title, refCode, lines, payNote, payTone = 'ok' }: { title: string; refCode: string; lines: string[]; payNote?: string; payTone?: 'ok' | 'info' | 'error' }) {
  return (
    <ScrollView contentContainerStyle={{ padding: 20, alignItems: 'center', gap: 6 }}>
      <Display size={40} style={{ textAlign: 'center', marginTop: 8 }}>You're booked</Display>
      <T bold style={{ textAlign: 'center' }}>{title}</T>
      {lines.map((l) => <T key={l} mute style={{ textAlign: 'center' }}>{l}</T>)}
      {payNote ? <View style={{ alignSelf: 'stretch' }}><Note tone={payTone}>{payNote}</Note></View> : null}
      <View style={s.qr}><QRCode value={refCode} size={170} color={C.ink} backgroundColor={C.white} /></View>
      <T size={14} mute>Show this code at the front desk</T>
      <Text style={{ fontFamily: F.display, fontSize: 26, color: C.ink, letterSpacing: 1 }}>{refCode}</Text>
      <View style={{ alignSelf: 'stretch', gap: 10, marginTop: 14 }}>
        <Button title="View booking" kind="green" onPress={() => { router.back(); router.push(`/booking/${refCode}`); }} />
        <Button title="Done" kind="ghost" onPress={() => router.back()} />
      </View>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  sw: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4, marginBottom: 6 },
  num: { width: 28, height: 28, borderRadius: 14, borderWidth: 1.5, borderColor: C.green, alignItems: 'center', justifyContent: 'center' },
  numT: { fontFamily: F.bold, color: C.green, fontSize: 14 },
  qr: { padding: 14, borderRadius: 12, borderWidth: 1, borderColor: C.line, marginTop: 12, backgroundColor: C.white },
});

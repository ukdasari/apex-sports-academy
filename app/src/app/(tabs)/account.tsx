import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Platform, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { ChevronIcon } from '@/components/icons';
import { Button, C, Card, Display, F, H2, Note, T, tap } from '@/components/ui';
import { myProgress, type Progress } from '@/lib/api';
import { signOut, useAuth } from '@/lib/auth';
import { askPermission, remindersOn, setRemindersOn } from '@/lib/reminders';
import { SITE, supabase } from '@/lib/supabase';
import { useData } from '@/lib/use-data';

export default function Account() {
  const { session, name, email } = useAuth();
  const prog = useData(myProgress);
  const [remind, setRemind] = useState(remindersOn());
  const [msg, setMsg] = useState('');

  async function toggleRemind(v: boolean) {
    if (v && !(await askPermission())) {
      setMsg('Turn on notifications for Apex in your phone settings to get reminders.');
      return;
    }
    setRemindersOn(v);
    setRemind(v);
  }
  function requestDelete() {
    const go = async () => {
      setMsg('Deleting your account…');
      const { error } = await supabase.rpc('delete_my_account');
      if (error) {
        setMsg('We couldn\'t delete your account. Check your connection and try again.');
        return;
      }
      await signOut();
      setMsg('Your account and personal details have been deleted.');
    };
    const title = 'Delete your account?';
    const body = 'This permanently deletes your login, profile and saved players, and removes your name, email and phone from past bookings. This can\'t be undone.';
    if (Platform.OS === 'web') {
      if (window.confirm(`${title}\n\n${body}`)) go();
      return;
    }
    Alert.alert(title, body, [
      { text: 'Keep my account', style: 'cancel' },
      { text: 'Delete account', style: 'destructive', onPress: go },
    ]);
  }

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.white }} contentContainerStyle={{ padding: 16, paddingBottom: 36 }}>
      {session ? (
        <View style={{ gap: 2 }}>
          <Display size={38}>{name || 'Your account'}</Display>
          <T mute>{email}</T>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          <Display size={38}>Join Apex</Display>
          <T mute>Keep your bookings, check-in codes, credits and your kids' progress in one place.</T>
          <Button title="Log in or create an account" onPress={() => router.push('/login')} />
        </View>
      )}
      {msg ? <Note>{msg}</Note> : null}

      {session ? (
        <>
          <H2>Players' progress</H2>
          {!prog.data ? <T mute>Loading…</T> : !prog.data.length ? <T mute>When your child joins a program, coach feedback shows up here.</T> : prog.data.map((p) => <PlayerCard key={p.player_id} p={p} />)}
        </>
      ) : null}

      <H2>Settings</H2>
      {Platform.OS !== 'web' ? (
        <View style={s.row}>
          <View style={{ flex: 1 }}>
            <T size={15.5}>Booking reminders</T>
            <T mute size={13}>2 hours before, and the evening before morning slots</T>
          </View>
          <Switch value={remind} onValueChange={(v) => { tap(); toggleRemind(v); }} trackColor={{ true: C.green, false: C.line }} thumbColor={C.white} />
        </View>
      ) : null}
      <View style={{ gap: 8, marginTop: 8 }}>
        <Link t="Membership plans" onPress={() => Linking.openURL(SITE + '/#membership')} />
        <Link t="Call the front desk" onPress={() => Linking.openURL('tel:+12145550123')} />
        <Link t="Directions" onPress={() => Linking.openURL('https://maps.google.com/?q=' + encodeURIComponent('1234 Main Street, Frisco, TX 75034'))} />
        <Link t="Privacy policy" onPress={() => Linking.openURL(SITE + '/privacy.html')} />
        <Link t="Terms" onPress={() => Linking.openURL(SITE + '/terms.html')} />
      </View>

      {session ? (
        <View style={{ gap: 10, marginTop: 24 }}>
          <Button title="Log out" kind="ghost" onPress={() => signOut()} />
          <Button title="Delete my account" kind="danger" onPress={requestDelete} />
        </View>
      ) : null}
      <T mute size={12} style={{ textAlign: 'center', marginTop: 20 }}>Apex Sports Academy · version {Constants.expoConfig?.version ?? '1.0.0'}</T>
    </ScrollView>
  );
}

function Link({ t, onPress }: { t: string; onPress: () => void }) {
  return <Card onPress={onPress} style={s.link}><T size={15.5} style={{ flex: 1 }}>{t}</T><ChevronIcon color="#8a968f" /></Card>;
}

function PlayerCard({ p }: { p: Progress }) {
  const last = p.notes[0];
  return (
    <Card style={{ gap: 6, marginBottom: 10 }}>
      <T bold>{p.player}</T>
      {p.programs?.length ? <T mute size={14}>{p.programs.join(', ')}</T> : null}
      {last ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
            {Object.entries(last.ratings ?? {}).map(([k, v]) => (
              <View key={k} style={{ minWidth: 90 }}>
                <Text style={{ fontFamily: F.semi, fontSize: 12.5, color: C.mute, textTransform: 'capitalize' }}>{k}</Text>
                <View style={{ flexDirection: 'row', gap: 3, marginTop: 3 }}>
                  {[1, 2, 3, 4, 5].map((i) => <View key={i} style={{ width: 14, height: 6, borderRadius: 2, backgroundColor: i <= +v ? C.green : C.line }} />)}
                </View>
              </View>
            ))}
          </View>
          {last.note ? <T size={14.5} style={{ marginTop: 4 }}>“{last.note}” — {last.coach}</T> : null}
          <T mute size={12.5}>{new Date(last.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · {p.notes.length} note{p.notes.length === 1 ? '' : 's'} so far</T>
        </>
      ) : <T mute size={14}>No coach notes yet.</T>}
    </Card>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  link: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14 },
});

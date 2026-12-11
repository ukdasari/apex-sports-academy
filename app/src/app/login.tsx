import * as AppleAuthentication from 'expo-apple-authentication';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { GoogleIcon } from '@/components/icons';
import { Button, C, F, Field, Note, Segmented, T } from '@/components/ui';
import { appleAvailable, resetPassword, signInApple, signInEmail, signInGoogle, signUpEmail } from '@/lib/auth';

type Mode = 'Log in' | 'Create account';

export default function Login() {
  const [mode, setMode] = useState<Mode>('Log in');
  const [forgot, setForgot] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState<'' | 'email' | 'google' | 'apple'>('');
  const [msg, setMsg] = useState<{ t: string; tone: 'ok' | 'error' | 'info' } | null>(null);
  const [apple, setApple] = useState(false);
  useEffect(() => { appleAvailable().then(setApple); }, []);

  const okEmail = /^\S+@\S+\.\S+$/.test(email.trim());
  const ok = forgot ? okEmail : mode === 'Log in' ? okEmail && pw.length >= 8 : okEmail && pw.length >= 8 && name.trim().length > 1;

  async function run(kind: 'email' | 'google' | 'apple', f: () => Promise<boolean | void | { needsConfirm: boolean }>) {
    setBusy(kind);
    setMsg(null);
    try {
      const r = await f();
      if (r && typeof r === 'object' && r.needsConfirm) {
        setMsg({ tone: 'ok', t: `Almost done. We sent a confirmation link to ${email.trim()}. Tap it, then log in here.` });
        setMode('Log in');
      } else if (r !== false) router.back();
    } catch (e: any) {
      setMsg({ tone: 'error', t: e.message || 'Something went wrong. Please try again.' });
    } finally {
      setBusy('');
    }
  }
  async function sendReset() {
    setBusy('email');
    try {
      await resetPassword(email);
      setMsg({ tone: 'ok', t: `If there's an account for ${email.trim()}, a reset link is on its way.` });
      setForgot(false);
    } catch (e: any) {
      setMsg({ tone: 'error', t: e.message });
    } finally {
      setBusy('');
    }
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 20, paddingBottom: 48 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentInsetAdjustmentBehavior="automatic">
      {!forgot ? (
        <>
          {apple ? (
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={mode === 'Log in' ? AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN : AppleAuthentication.AppleAuthenticationButtonType.SIGN_UP}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={8}
              style={{ height: 52, marginBottom: 10 }}
              onPress={() => run('apple', signInApple)}
            />
          ) : null}
          <Button title="Continue with Google" kind="ghost" icon={<GoogleIcon />} busy={busy === 'google'} onPress={() => run('google', signInGoogle)} style={{ borderColor: C.line }} />
          <View style={s.or}><View style={s.line} /><Text style={s.orT}>or use your email</Text><View style={s.line} /></View>
          <Segmented value={mode} options={['Log in', 'Create account'] as const} onChange={(m) => { setMode(m); setMsg(null); }} />
          <View style={{ marginTop: 16 }}>
            {mode === 'Create account' ? <Field label="Full name" value={name} onChangeText={setName} autoComplete="name" textContentType="name" /> : null}
            <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" textContentType="emailAddress" />
            {mode === 'Create account' ? <Field label="Mobile number (optional)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" autoComplete="tel" /> : null}
            <Field label="Password" value={pw} onChangeText={setPw} secureTextEntry autoComplete={mode === 'Log in' ? 'current-password' : 'new-password'}
              textContentType={mode === 'Log in' ? 'password' : 'newPassword'} placeholder={mode === 'Create account' ? 'At least 8 characters' : undefined} />
          </View>
          {msg ? <Note tone={msg.tone}>{msg.t}</Note> : null}
          <Button title={mode} kind="green" busy={busy === 'email'} disabled={!ok}
            onPress={() => run('email', () => (mode === 'Log in' ? signInEmail(email, pw) : signUpEmail(name, email, phone, pw)))} style={{ marginTop: 4 }} />
          {mode === 'Log in' ? <Button title="Forgot password?" kind="ghost" small onPress={() => { setForgot(true); setMsg(null); }} style={{ marginTop: 10, borderWidth: 0 }} /> : null}
        </>
      ) : (
        <>
          <T>Enter your email and we'll send you a link to set a new password.</T>
          <View style={{ marginTop: 14 }}>
            <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" />
          </View>
          {msg ? <Note tone={msg.tone}>{msg.t}</Note> : null}
          <Button title="Send reset link" kind="green" busy={!!busy} disabled={!ok} onPress={sendReset} />
          <Button title="Back to log in" kind="ghost" small onPress={() => setForgot(false)} style={{ marginTop: 10, borderWidth: 0 }} />
        </>
      )}
      <T mute size={12.5} style={{ marginTop: 22, textAlign: 'center' }}>By continuing you agree to our terms and privacy policy.</T>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  or: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 18 },
  line: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: C.line },
  orT: { fontFamily: F.reg, color: C.mute, fontSize: 13.5 },
});

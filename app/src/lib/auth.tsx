import type { Session } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';

import { resetClient, SITE, supabase } from './supabase';

WebBrowser.maybeCompleteAuthSession();

type Ctx = { session: Session | null; ready: boolean; name: string; email: string };
const AuthCtx = createContext<Ctx>({ session: null, ready: false, name: '', email: '' });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  const meta = (session?.user?.user_metadata ?? {}) as Record<string, string>;
  return (
    <AuthCtx.Provider value={{ session, ready, name: meta.full_name || meta.name || '', email: session?.user?.email ?? '' }}>
      {children}
    </AuthCtx.Provider>
  );
}
export const useAuth = () => useContext(AuthCtx);

const nice = (m: string) =>
  /invalid login/i.test(m) ? 'That email and password don\'t match. Try again or reset your password.'
  : /not confirmed/i.test(m) ? 'Please confirm your email first. We sent you a link when you signed up.'
  : /already registered/i.test(m) ? 'There\'s already an account with that email. Log in instead.'
  : /password/i.test(m) ? 'Passwords need at least 8 characters.'
  : m;

export async function signInEmail(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw new Error(nice(error.message));
}
export async function signUpEmail(name: string, email: string, phone: string, password: string) {
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: { data: { full_name: name.trim(), phone: phone.trim() }, emailRedirectTo: SITE + '/#dashboard' },
  });
  if (error) throw new Error(nice(error.message));
  return { needsConfirm: !data.session };
}
export async function resetPassword(email: string) {
  const { error } = await resetClient.auth.resetPasswordForEmail(email.trim(), { redirectTo: SITE + '/' });
  if (error) throw new Error(nice(error.message));
}

/** Google through Supabase, in the system browser sheet. Needs the app's redirect URL in Supabase → Auth → URL configuration. */
export async function signInGoogle() {
  const redirectTo = Linking.createURL('auth-callback');
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo, skipBrowserRedirect: true, queryParams: { prompt: 'select_account' } },
  });
  if (error || !data?.url) throw new Error('Google sign-in isn\'t available right now.');
  const res = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (res.type !== 'success') return false;
  const u = new URL(res.url);
  const code = u.searchParams.get('code');
  const err = u.searchParams.get('error_description');
  if (err) throw new Error(err);
  if (!code) throw new Error('Google sign-in didn\'t finish. Please try again.');
  const { error: e2 } = await supabase.auth.exchangeCodeForSession(code);
  if (e2) throw new Error(nice(e2.message));
  return true;
}

export const appleAvailable = () => (Platform.OS === 'ios' ? AppleAuthentication.isAvailableAsync() : Promise.resolve(false));
/** Native Sign in with Apple (required by the App Store when Google sign-in is offered). */
export async function signInApple() {
  try {
    const cred = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
    });
    if (!cred.identityToken) throw new Error('Apple didn\'t return a sign-in token.');
    const { error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: cred.identityToken });
    if (error) throw new Error(nice(error.message));
    const full = [cred.fullName?.givenName, cred.fullName?.familyName].filter(Boolean).join(' ');
    if (full) await supabase.auth.updateUser({ data: { full_name: full } });
    return true;
  } catch (e: any) {
    if (e?.code === 'ERR_REQUEST_CANCELED') return false;
    throw e;
  }
}
export const signOut = () => supabase.auth.signOut();

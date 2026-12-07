import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { checkout, wallet } from './api';
import { supabase } from './supabase';

/** Pays for a booking: account credit first (if signed in), then Stripe Checkout in the in-app browser.
 *  Returns 'paid' | 'pending' (closed without paying) | 'error'. */
export async function payFor(ref: string, email: string, signedIn: boolean): Promise<{ state: 'paid' | 'pending' | 'error'; credit?: number }> {
  try {
    let useCredit = false;
    if (signedIn) {
      try { useCredit = (await wallet()).credit > 0; } catch {}
    }
    const r = await checkout(ref, email, useCredit, Platform.OS === 'web' ? '#paid=' + ref : undefined);
    if (r.paid) return { state: 'paid', credit: r.credit };
    if (!r.url) return { state: 'error' };
    if (Platform.OS === 'web') { window.location.assign(r.url); return { state: 'pending' }; }
    // The website's #app-paid page sends people back to apexsports://paid, which closes this sheet.
    await WebBrowser.openAuthSessionAsync(r.url, Linking.createURL('paid'));
    return { state: (await isPaid(ref)) ? 'paid' : 'pending' };
  } catch {
    return { state: 'error' };
  }
}

/** Checks the booking's payment status (the Stripe webhook updates it within a few seconds). */
export async function isPaid(ref: string, tries = 4): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    for (const t of ['bookings', 'dropins']) {
      const { data } = await supabase.from(t).select('payment_status').eq('ref', ref).maybeSingle();
      if (data && (data as any).payment_status === 'paid') return true;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  return false;
}

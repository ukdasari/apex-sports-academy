import 'expo-sqlite/localStorage/install';

import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

// Same project as the website. The publishable key is safe to ship in an app: row-level security protects the data.
const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? 'https://rdqseeeecvdmnawiqhyz.supabase.co';
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_aImuHl_23gRpyc4f7tGulw_mvxHhfGp';

export const supabase = createClient(url, key, {
  auth: {
    storage: localStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
    flowType: 'pkce',
  },
});

// Refresh the session only while the app is in the foreground.
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

export const SITE = 'https://txprosper-projectshowcase.com';

/** Password-reset emails open on the website, which can't redeem the app's PKCE code.
 *  This stateless client asks for a link the website can finish on its own. */
export const resetClient = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, flowType: 'implicit' },
});

import { Archivo_400Regular, Archivo_600SemiBold, Archivo_700Bold, useFonts } from '@expo-google-fonts/archivo';
import { DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { C, F } from '@/components/ui';
import { AuthProvider } from '@/lib/auth';

SplashScreen.preventAutoHideAsync();

const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, primary: C.green, background: C.white, text: C.ink, border: C.line } };

export default function RootLayout() {
  const [loaded] = useFonts({
    Archivo_400Regular, Archivo_600SemiBold, Archivo_700Bold,
    'ArchivoCondensed-Black': require('@/assets/fonts/ArchivoCondensed-Black.ttf'),
    'ArchivoCondensed-ExtraBold': require('@/assets/fonts/ArchivoCondensed-ExtraBold.ttf'),
  });
  useEffect(() => { if (loaded) SplashScreen.hideAsync(); }, [loaded]);
  if (!loaded) return null;
  return (
    <AuthProvider>
      <ThemeProvider value={theme}>
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerTintColor: C.green, headerTitleStyle: { fontFamily: F.heavy, fontSize: 19, color: C.ink }, headerBackButtonDisplayMode: 'minimal', headerTransparent: false, headerStyle: { backgroundColor: C.white }, headerShadowVisible: true, contentStyle: { backgroundColor: C.white } }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="book" options={{ title: 'Book a court', presentation: 'modal' }} />
          <Stack.Screen name="trial" options={{ title: 'Free trial class', presentation: 'modal' }} />
          <Stack.Screen name="dropin" options={{ title: 'Drop into a class', presentation: 'modal' }} />
          <Stack.Screen name="login" options={{ title: 'Log in', presentation: 'modal' }} />
          <Stack.Screen name="booking/[ref]" options={{ title: 'Booking' }} />
        </Stack>
      </ThemeProvider>
    </AuthProvider>
  );
}

import { Tabs } from 'expo-router';

import { CalendarIcon, CourtIcon, UserIcon, WalletIcon, WhistleIcon } from '../../components/icons';
import { C, F } from '../../components/ui';

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: C.green,
        tabBarInactiveTintColor: '#7d8a83',
        tabBarLabelStyle: { fontFamily: F.semi, fontSize: 11.5 },
        tabBarStyle: { borderTopColor: C.line },
        headerTitleStyle: { fontFamily: F.heavy, fontSize: 20, color: C.ink },
        headerShadowVisible: false,
      }}>
      <Tabs.Screen name="index" options={{ title: 'Home', headerShown: false, tabBarIcon: ({ color }) => <CourtIcon color={String(color)} /> }} />
      <Tabs.Screen name="bookings" options={{ title: 'My bookings', tabBarLabel: 'Bookings', tabBarIcon: ({ color }) => <CalendarIcon color={String(color)} /> }} />
      <Tabs.Screen name="classes" options={{ title: 'Classes', tabBarIcon: ({ color }) => <WhistleIcon color={String(color)} /> }} />
      <Tabs.Screen name="wallet" options={{ title: 'Wallet', tabBarIcon: ({ color }) => <WalletIcon color={String(color)} /> }} />
      <Tabs.Screen name="account" options={{ title: 'Account', tabBarIcon: ({ color }) => <UserIcon color={String(color)} /> }} />
    </Tabs>
  );
}

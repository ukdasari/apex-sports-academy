import { router } from 'expo-router';
import { View } from 'react-native';

import { Button, Display, T } from './ui';

export function SignInPrompt({ title, text }: { title: string; text: string }) {
  return (
    <View style={{ padding: 24, gap: 10, flex: 1, justifyContent: 'center' }}>
      <Display size={38}>{title}</Display>
      <T mute>{text}</T>
      <Button title="Log in or create an account" onPress={() => router.push('/login')} style={{ marginTop: 8 }} />
      <Button title="Book without an account" kind="ghost" onPress={() => router.push('/book')} />
    </View>
  );
}

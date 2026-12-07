import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import {
  ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type PressableProps, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const C = {
  green: '#0f5a46', green2: '#0a4033', night: '#07130f', ink: '#13211b', mute: '#55625b', line: '#d9e1dc',
  ice: '#f0f3f1', mint: '#e8f2ed', gold: '#f2b61f', white: '#ffffff', red: '#b3261e', ok: '#10783f',
};
export const F = {
  display: 'ArchivoCondensed-Black', heavy: 'ArchivoCondensed-ExtraBold',
  reg: 'Archivo_400Regular', semi: 'Archivo_600SemiBold', bold: 'Archivo_700Bold',
};

export const tap = () => { if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {}); };

export function Screen({ children, scroll = true, pad = true, style }: { children: ReactNode; scroll?: boolean; pad?: boolean; style?: StyleProp<ViewStyle> }) {
  const ins = useSafeAreaInsets();
  const inner = [pad && { paddingHorizontal: 20 }, { paddingBottom: 32 }, style];
  if (!scroll) return <View style={[{ flex: 1, backgroundColor: C.white }, inner]}>{children}</View>;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.white }} contentContainerStyle={[inner, { paddingTop: 0 }]} contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled">
      {children}
      <View style={{ height: ins.bottom }} />
    </ScrollView>
  );
}

export function Display({ children, style, color = C.ink, size = 44 }: { children: ReactNode; style?: StyleProp<TextStyle>; color?: string; size?: number }) {
  return <Text style={[{ fontFamily: F.display, fontSize: size, lineHeight: size * 0.95, color, textTransform: 'uppercase' }, style]}>{children}</Text>;
}
export function H2({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text accessibilityRole="header" style={[{ fontFamily: F.heavy, fontSize: 24, color: C.ink, marginTop: 26, marginBottom: 10 }, style]}>{children}</Text>;
}
export function T({ children, style, mute, bold, size = 16, numberOfLines }: { children: ReactNode; style?: StyleProp<TextStyle>; mute?: boolean; bold?: boolean; size?: number; numberOfLines?: number }) {
  return (
    <Text numberOfLines={numberOfLines} style={[{ fontFamily: bold ? F.bold : F.reg, fontSize: size, lineHeight: size * 1.4, color: mute ? C.mute : C.ink }, style]}>
      {children}
    </Text>
  );
}

type BtnKind = 'gold' | 'green' | 'ghost' | 'light' | 'danger';
export function Button({ title, kind = 'gold', onPress, disabled, busy, style, small, icon }: {
  title: string; kind?: BtnKind; onPress?: () => void; disabled?: boolean; busy?: boolean; style?: StyleProp<ViewStyle>; small?: boolean; icon?: ReactNode;
}) {
  const bg = { gold: C.gold, green: C.green, ghost: 'transparent', light: C.white, danger: 'transparent' }[kind];
  const fg = { gold: C.ink, green: C.white, ghost: C.green, light: C.ink, danger: C.red }[kind];
  const bd = { gold: C.gold, green: C.green, ghost: C.line, light: C.white, danger: '#e6b8b4' }[kind];
  return (
    <Pressable
      accessibilityRole="button" accessibilityState={{ disabled: !!disabled || !!busy }} disabled={disabled || busy}
      onPress={() => { tap(); onPress?.(); }}
      style={({ pressed }) => [s.btn, small && s.btnSm, { backgroundColor: bg, borderColor: bd, opacity: disabled ? 0.45 : pressed ? 0.82 : 1 }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : (<>{icon}<Text style={{ fontFamily: F.bold, fontSize: small ? 14.5 : 16.5, color: fg }}>{title}</Text></>)}
    </Pressable>
  );
}

export function Card({ children, style, onPress, ...p }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void } & Omit<PressableProps, 'style' | 'children'>) {
  if (!onPress) return <View style={[s.card, style]}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" onPress={() => { tap(); onPress(); }} style={({ pressed }) => [s.card, pressed && { backgroundColor: C.ice }, style]} {...p}>
      {children}
    </Pressable>
  );
}

export function Segmented<T extends string>({ value, options, onChange, dark }: { value: T; options: readonly T[]; onChange: (v: T) => void; dark?: boolean }) {
  return (
    <View style={[s.seg, dark && { backgroundColor: '#ffffff1f' }]} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o === value;
        return (
          <Pressable key={o} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => { tap(); onChange(o); }}
            style={[s.segBtn, on && { backgroundColor: dark ? C.gold : C.green }]}>
            <Text numberOfLines={1} style={{ fontFamily: F.semi, fontSize: 14, color: on ? (dark ? C.ink : C.white) : dark ? C.white : C.ink }}>{o}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Chip({ label, sub, on, onPress, disabled, style }: { label: string; sub?: string; on?: boolean; onPress?: () => void; disabled?: boolean; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!on, disabled: !!disabled }} disabled={disabled} onPress={() => { tap(); onPress?.(); }}
      style={({ pressed }) => [s.chip, on && { backgroundColor: C.green, borderColor: C.green }, disabled && { opacity: 0.4 }, pressed && !on && { backgroundColor: C.mint }, style]}>
      <Text style={{ fontFamily: F.heavy, fontSize: 20, color: on ? C.white : C.ink }}>{label}</Text>
      {sub ? <Text style={{ fontFamily: F.reg, fontSize: 12.5, color: on ? '#d9e9e1' : C.mute, marginTop: 1 }}>{sub}</Text> : null}
    </Pressable>
  );
}

export function Field({ label, error, ...p }: TextInputProps & { label: string; error?: string }) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={{ fontFamily: F.semi, fontSize: 14.5, color: C.ink, marginBottom: 6 }}>{label}</Text>
      <TextInput placeholderTextColor="#8a968f" {...p} style={[s.input, error ? { borderColor: C.red } : null, p.style]} accessibilityLabel={label} />
      {error ? <Text style={{ color: C.red, fontFamily: F.reg, fontSize: 13.5, marginTop: 4 }}>{error}</Text> : null}
    </View>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <View style={{ padding: 28, alignItems: 'center', gap: 10 }}>
      <ActivityIndicator color={C.green} />
      <T mute size={14}>{label}</T>
    </View>
  );
}
export function Note({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'error' | 'ok' }) {
  const c = { info: [C.mint, C.ink], error: ['#fbeceb', C.red], ok: ['#e5f4ea', C.ok] }[tone];
  return <View style={{ backgroundColor: c[0], borderRadius: 8, padding: 12, marginVertical: 8 }}><Text style={{ fontFamily: F.reg, color: c[1], fontSize: 14.5, lineHeight: 20 }}>{children}</Text></View>;
}
export function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={s.row}>
      <T mute size={15}>{label}</T>
      <T bold size={15} style={{ flexShrink: 1, textAlign: 'right' }}>{value}</T>
    </View>
  );
}
export function Badge({ text, tone }: { text: string; tone?: 'ok' | 'wait' | 'off' }) {
  const t = tone ?? (/paid|confirmed|active|attended|free/.test(text) ? 'ok' : /cancel/.test(text) ? 'off' : 'wait');
  const c = { ok: ['#e5f4ea', C.ok], wait: ['#fdf3d7', '#7a5300'], off: ['#eeeeee', '#666'] }[t];
  return <View style={{ backgroundColor: c[0], borderRadius: 4, paddingHorizontal: 7, paddingVertical: 2, alignSelf: 'flex-start' }}><Text style={{ fontFamily: F.semi, fontSize: 12.5, color: c[1] }}>{text}</Text></View>;
}

const s = StyleSheet.create({
  btn: { minHeight: 52, borderRadius: 8, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, flexDirection: 'row', gap: 8 },
  btnSm: { minHeight: 42, paddingHorizontal: 14 },
  card: { borderWidth: 1, borderColor: C.line, borderRadius: 10, padding: 16, backgroundColor: C.white },
  seg: { flexDirection: 'row', backgroundColor: C.ice, borderRadius: 8, padding: 3, gap: 3 },
  segBtn: { flex: 1, minHeight: 40, borderRadius: 6, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  chip: { borderWidth: 1, borderColor: C.line, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 12, backgroundColor: C.white, minWidth: 76 },
  input: { borderWidth: 1.5, borderColor: C.line, borderRadius: 8, minHeight: 50, paddingHorizontal: 14, fontSize: 16.5, fontFamily: 'Archivo_400Regular', color: C.ink, backgroundColor: C.white },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 9, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
});

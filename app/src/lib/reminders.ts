import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import type { Item } from './api';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

const KEY = 'apx_reminders';
const load = (): Record<string, string[]> => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
};
const save = (m: Record<string, string[]>) => localStorage.setItem(KEY, JSON.stringify(m));

export const remindersOn = () => localStorage.getItem('apx_remind') !== 'off';
export const setRemindersOn = (on: boolean) => localStorage.setItem('apx_remind', on ? 'on' : 'off');

export async function askPermission() {
  if (Platform.OS === 'web') return false;
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  const r = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowBadge: false, allowSound: true } });
  return r.granted;
}

/** Keeps phone reminders in step with upcoming bookings: 2 hours before, plus the evening before for morning slots. */
export async function syncReminders(items: Item[]) {
  if (Platform.OS === 'web') return;
  const map = load();
  const live = new Set<string>();
  const ok = remindersOn() && (await Notifications.getPermissionsAsync()).granted;
  for (const it of items) {
    const start = new Date(it.starts).getTime();
    if (!ok || it.status === 'cancelled' || start < Date.now()) continue;
    live.add(it.ref);
    if (map[it.ref]) continue;
    const ids: string[] = [];
    const at2 = start - 2 * 36e5;
    if (at2 > Date.now())
      ids.push(await Notifications.scheduleNotificationAsync({
        content: { title: `${it.title} in 2 hours`, body: `${it.sub ? it.sub + ' · ' : ''}Check in at the front desk 10 minutes early.`, data: { ref: it.ref } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at2 },
      }));
    const d = new Date(start);
    if (d.getHours() < 12) {
      const eve = new Date(start);
      eve.setDate(eve.getDate() - 1);
      eve.setHours(19, 0, 0, 0);
      if (eve.getTime() > Date.now())
        ids.push(await Notifications.scheduleNotificationAsync({
          content: { title: `Tomorrow: ${it.title}`, body: d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) + ' at Apex Sports Academy', data: { ref: it.ref } },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: eve },
        }));
    }
    map[it.ref] = ids;
  }
  for (const ref of Object.keys(map))
    if (!live.has(ref)) {
      for (const id of map[ref]) await Notifications.cancelScheduledNotificationAsync(id).catch(() => {});
      delete map[ref];
    }
  save(map);
}

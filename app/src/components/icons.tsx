import Svg, { Circle, Path, Rect } from 'react-native-svg';

type P = { color: string; size?: number };
const base = (size: number) => ({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none' as const });

/** Court outline: the app's "home" mark. */
export const CourtIcon = ({ color, size = 24 }: P) => (
  <Svg {...base(size)}><Rect x="3" y="5" width="18" height="14" rx="1.5" stroke={color} strokeWidth={2} /><Path d="M12 3v18M3 9h18M3 15h18" stroke={color} strokeWidth={1.6} /></Svg>
);
export const CalendarIcon = ({ color, size = 24 }: P) => (
  <Svg {...base(size)}><Rect x="3.5" y="5" width="17" height="15" rx="2" stroke={color} strokeWidth={2} /><Path d="M8 3v4M16 3v4M3.5 10h17" stroke={color} strokeWidth={2} strokeLinecap="round" /></Svg>
);
export const WhistleIcon = ({ color, size = 24 }: P) => (
  <Svg {...base(size)}><Circle cx="9" cy="14" r="5.5" stroke={color} strokeWidth={2} /><Path d="M12.5 9.5 21 6v4l-6.5 2" stroke={color} strokeWidth={2} strokeLinejoin="round" /><Circle cx="9" cy="14" r="1.6" fill={color} /></Svg>
);
export const WalletIcon = ({ color, size = 24 }: P) => (
  <Svg {...base(size)}><Rect x="3" y="6" width="18" height="13" rx="2" stroke={color} strokeWidth={2} /><Path d="M16 12.5h2.5M3 9.5h18" stroke={color} strokeWidth={2} strokeLinecap="round" /></Svg>
);
export const UserIcon = ({ color, size = 24 }: P) => (
  <Svg {...base(size)}><Circle cx="12" cy="8.5" r="4" stroke={color} strokeWidth={2} /><Path d="M4.5 20c1.2-3.6 4-5.5 7.5-5.5s6.3 1.9 7.5 5.5" stroke={color} strokeWidth={2} strokeLinecap="round" /></Svg>
);
export const QrIcon = ({ color, size = 20 }: P) => (
  <Svg {...base(size)}><Rect x="3" y="3" width="7" height="7" stroke={color} strokeWidth={2} /><Rect x="14" y="3" width="7" height="7" stroke={color} strokeWidth={2} /><Rect x="3" y="14" width="7" height="7" stroke={color} strokeWidth={2} /><Path d="M14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14v2" stroke={color} strokeWidth={2} /></Svg>
);
export const ChevronIcon = ({ color, size = 18 }: P) => (
  <Svg {...base(size)}><Path d="m9 5 7 7-7 7" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" /></Svg>
);
export const GoogleIcon = ({ size = 18 }: { size?: number }) => (
  <Svg width={size} height={size} viewBox="0 0 48 48">
    <Path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <Path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <Path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <Path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </Svg>
);

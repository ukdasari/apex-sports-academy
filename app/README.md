# Apex Sports Academy — mobile app

Expo (React Native) app for members and parents. It uses the same Supabase project as the website, so accounts, bookings, credits and gift cards are shared.

## What's in it
- **Home**: "Courts free today" board — tap a time and the booking opens with sport, day, time and court filled in.
- **Book a court**: day → time → court → length → pay (account credit first, then Stripe Checkout) or pay at the desk.
- **Free trial class** and **drop-in classes** (uses class-pack credits when you have them).
- **My bookings**: upcoming/past, QR check-in code, pay, cancel (same refund rules as the website), Google Calendar.
- **Wallet**: account credit, class credits, redeem gift cards, history.
- **Account**: kids' coach feedback, booking reminders (local notifications), delete-account request.
- Sign in with email, Google, and Apple (iOS).

## Run it on your phone (Expo Go)
```bash
cd app
npm install
npx expo start
```
Scan the QR code with the Camera app (iPhone) or Expo Go (Android). Phone and computer must be on the same Wi-Fi.

## Build for the stores
```bash
npm install -g eas-cli   # or use npx eas-cli@latest
eas login
eas build --platform ios      # then: eas submit --platform ios
eas build --platform android  # then: eas submit --platform android
```
Before the first iOS release: enable **Apple** under Supabase → Authentication → Providers and add the bundle ID `com.apexsportsacademy.app` as a client ID.

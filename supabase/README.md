# Apex Sports Academy — Supabase setup

About 20 minutes, start to finish. You need: a Supabase account, and somewhere to host `index.html` (Cloudflare Pages, Netlify, Vercel or any static host).

## Files

| File | What it does |
|---|---|
| `index.html` | The website. Runs in **demo mode** until you add your keys. |
| `supabase/schema.sql` | Tables, security rules, and the functions the site calls. |
| `supabase/seed.sql` | Starting data: sports and hourly rates, 32 courts/tables, plans, classes, camps, events. |
| `supabase/functions/notify/index.ts` | Sends confirmation emails and texts (step 7). |
| `supabase/features.sql` | Waitlists, reminders, court map, class packs, gift cards, leagues, reviews, check-in, coach and admin tools (run after the others). |
| `supabase/notifications.sql` | Only if you ran an **older** `schema.sql`: adds the email/text trigger and SMS opt-in. |

## 1. Create the project

1. In Supabase, create a **New project**. Pick a region near Dallas (US East or US Central).
2. Save the database password somewhere safe.

## 2. Create the database

1. Open **SQL Editor → New query**.
2. Paste all of `schema.sql` and press **Run**. It should say "Success. No rows returned".
3. Make another new query, paste `seed.sql`, and **Run** it.
4. Open **Table Editor**. You should see `courts` (32 rows), `plans` (4), `programs` (13), `batches` (13), `camps` (3) and `events` (4).

## 3. Turn on email sign-in

1. **Authentication → Sign In / Providers**: make sure **Email** is enabled.
2. **Authentication → URL Configuration**:
   - **Site URL**: your live address, e.g. `https://apexsportsacademy.com`
   - **Redirect URLs**: add the same address, plus any preview address you test on.
3. **Sign-in emails:** Supabase's built-in sender is for testing only. It sends very few emails an hour and may only deliver to your own team's addresses, so sign-in links won't reach customers. Fix it in **Authentication → Emails → SMTP settings** using Resend (set up in step 7a):
   - Host `smtp.resend.com`, port `465`, username `resend`, password: your Resend API key
   - Sender email: an address on your verified domain, e.g. `no-reply@yourdomain.com`

## 4. Connect the website

1. Go to **Project Settings → API Keys** (on some projects: **Settings → API**). Copy:
   - the **Project URL**, like `https://abcdefgh.supabase.co`
   - the **publishable key** (`sb_publishable_…`), or the legacy **anon public** key
2. In `index.html`, find this line near the bottom and paste both in:

   ```html
   <script>window.APEX_CONFIG={supabaseUrl:'https://abcdefgh.supabase.co',supabaseAnonKey:'sb_publishable_...'};</script>
   ```

   This key is meant to be public, and the security rules protect the data. **Never** put the `service_role` or secret key in the website.

## Add your own photos (optional)

Every picture on the site is a built-in illustration until you swap in a photo.

1. Make an `images` folder next to `index.html` and put your photos in it. Landscape JPGs about 1600 px wide work best for the hero. The others can be around 1000 px wide.
2. In `index.html`, fill in the `photos` list inside `APEX_CONFIG`, for example `hero:'images/hero.jpg', badminton:'images/badminton.jpg'`.
3. The slots are:

| Slot | Where it shows |
|---|---|
| `hero` | Top of the page |
| `badminton`, `pickleball`, `tabletennis` | Sport cards |
| `tournament`, `class`, `coach`, `night`, `shop`, `lounge` | Gallery |

Photos are cropped to fill their box. If a file is missing, the illustration shows instead.

## 5. Put the site online

Upload `index.html` to your host. On Cloudflare: **Workers & Pages → Create → Pages → Upload assets**, drop the file in, then attach your domain. It has to be a real web address: the preview inside Claude blocks outside connections, so it always runs in demo mode.

## 6. Make yourself an admin

Sign in once on the live site (**My account** → email link), then run this in the SQL Editor:

```sql
update public.profiles set role = 'admin' where email = 'you@yourdomain.com';
```

Admins and staff can read and update every booking, enrollment, membership and message. Everyone else sees only their own.

## 7. Turn on confirmation emails and texts

Every booking and sign-up sends:
- a **confirmation email** to the customer (reference number, details, what happens next)
- an **alert email** to your staff inbox
- a **text message**, but only if the customer ticked "Text me my confirmation"

### 7a. Email (Resend), about 15 minutes
1. Sign up at resend.com, then go to **Domains → Add domain** and add your domain.
2. Resend shows a few DNS records. Add them in Cloudflare DNS (or wherever your DNS is) and wait for "Verified". Without this, emails can't be sent from your domain.
3. Go to **API Keys → Create** and copy the key (`re_…`).

### 7b. Text messages (Twilio): optional, allow a few days
1. Sign up at twilio.com and buy a phone number with SMS.
2. **Required for US numbers:** carriers block texts from unregistered business numbers. In the Twilio console, complete **A2P 10DLC** registration (for a local number) or **toll-free verification** (for a toll-free number). Approval usually takes a few days. Until then texts may not be delivered.
3. Copy your **Account SID**, **Auth Token** and the phone number.
4. On a Twilio trial account, you can only text numbers you've verified, and every message starts with a trial notice.

You can skip Twilio entirely. Emails still work and the site simply won't send texts.

### 7c. Deploy the function
1. In Supabase: **Edge Functions → Deploy a new function → Via Editor**. Name it `notify`, paste all of `functions/notify/index.ts`, and press **Deploy**.
   (With the Supabase CLI instead: `supabase functions deploy notify --no-verify-jwt`.)
2. Open the function's **Settings** and turn **off** "Verify JWT" (or "Enforce JWT verification"). The database proves who it is with a secret header instead.
3. Copy the function URL, like `https://abcdefgh.supabase.co/functions/v1/notify`.
4. **Edge Functions → Secrets**: add these.

| Secret | Value |
|---|---|
| `WEBHOOK_SECRET` | Any long random string (make one at 1password.com/password-generator) |
| `RESEND_API_KEY` | `re_…` from 7a |
| `EMAIL_FROM` | `Apex Sports Academy <bookings@yourdomain.com>` (must use your verified domain) |
| `ACADEMY_EMAIL` | Your staff inbox, e.g. `info@yourdomain.com` |
| `ACADEMY_NAME` | `Apex Sports Academy` |
| `ACADEMY_PHONE` | `(214) 555-0123` |
| `ACADEMY_ADDRESS` | `1234 Main Street, Frisco, TX 75034` |
| `SITE_URL` | `https://yourdomain.com` |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | From 7b. `TWILIO_FROM` is your Twilio number like `+12145550000`, or a Messaging Service SID starting `MG` |

### 7d. Connect the database to the function
In **SQL Editor**, run the following with your own URL and the same secret:

```sql
insert into public.app_settings (key, value) values
  ('notify_url',    'https://abcdefgh.supabase.co/functions/v1/notify'),
  ('notify_secret', 'the-same-long-random-string-as-WEBHOOK_SECRET')
on conflict (key) do update set value = excluded.value;
```

If you ran an older `schema.sql` before this step existed, run `notifications.sql` first. It's safe to run more than once.

### 7e. Check it
Make a booking on the live site with your own email and phone, ticking "Text me my confirmation". Within a minute you should get the email and text, and the staff inbox should get an alert. If nothing arrives:
- **Edge Functions → notify → Logs** shows one line per booking, e.g. `customer: sent, staff: sent, sms: sent`, or the exact error from Resend or Twilio.
- No log line at all means the database isn't calling the function. Re-check `app_settings` (URL and secret), and that "Verify JWT" is off.
- `skipped (no RESEND_API_KEY / EMAIL_FROM)` means a secret is missing.
- Resend error 403 or "domain not verified": finish 7a step 2.
- Twilio error 30034 or similar: the number isn't registered yet (7b step 2).

## 8. Test it (5 minutes)

1. **Book a court** for tomorrow. Note the reference number, then check `bookings` in Table Editor.
2. Book the same time again from a private window, until every court shows taken. That time should then appear crossed out.
3. Send the contact form, then check `contact_messages`.
4. Go to **My account**, sign in with the email you booked with, and cancel the booking.
5. In Table Editor, change a price in `plans` and reload the site. The new price shows.

## How it works

- **No double bookings.** A database rule (`no_double_booking`) won't let two active bookings overlap on the same court, even if two people press Confirm at the same moment. The site picks the first free court for you.
- **Live availability.** The time step asks the database how many courts are free each hour (`get_availability`).
- **Server-side checks.** Every wizard sends its answers to `submit_flow`. The database checks them (opening hours, dates, capacity, valid email, waiver agreed), works out the price itself, and saves the row and the waiver. Visitors can't write to tables directly.
- **Member rate.** The 20% court discount applies only when the email has a membership with status `active`. A new membership starts as `pending`. Staff set it to `active` once paid.
- **Capacity.** Classes (`batches.capacity`) and camps (`camps.capacity`) stop taking sign-ups when full, and the site shows "Full" or the spots left.
- **Status.** New records start as `pending`. Staff change status in Table Editor: bookings `confirmed` or `cancelled`, memberships `active`, and so on. Pending bookings still hold their court.
- **Your content lives in the database.** Plans, classes and times, camps and events load from Supabase, so edit them there. Sports, courts and hourly rates are in `sports` and `courts`. If the database can't be reached, the site falls back to its built-in sample content.

## 9. Feature pack (features.sql)

Run `payments.sql`, `messaging.sql`, `hardening.sql` and then `features.sql` in the SQL Editor (each is safe to run again). Then redeploy the `payments` and `notify` Edge Functions from `supabase/functions/` (Verify JWT off for both). It adds:

| Feature | Where |
|---|---|
| Event capacity, waitlists for full camps, events, classes and leagues; the next person is emailed automatically when someone cancels | Website + Admin → Waitlist |
| Reminders 24 h and 2 h before courts and free classes, the day before events, 3 days before camps, and a review request the day after | Runs every 15 minutes (pg_cron job `apex-tick`) |
| Court map: pick the exact court and time | Book a court |
| Add to Google Calendar / .ics on the confirmation screen, in emails and in the dashboard | |
| Class packs and drop-in classes (credits used automatically) | Shop section, schedule "Drop in", Wallet |
| Gift cards emailed with a code; redeem into account credit, used automatically at checkout | Shop section, Wallet |
| QR check-in codes for every booking; staff scan them | Dashboard → Check-in |
| Coach role: class rosters, attendance, feedback for families, message a class | Dashboard → My classes |
| Player progress from coaches | Dashboard → Players |
| Member cancellations with automatic refunds (courts/drop-ins 12 h, events 48 h, camps 7 days, leagues before start) | Dashboard → Bookings / Classes |
| Staff refunds (full or partial) | Admin → Recent payments |
| Admin dashboard: revenue, check-ins, members, charts, today's schedule | Dashboard → Admin |
| Manage classes, camps, events, leagues, packs and gallery photos without code | Dashboard → Manage site |
| Leagues (round robin) and challenge ladders with live standings | Leagues section, Dashboard → Leagues |
| Reviews: members post, staff approve, homepage shows them | Dashboard → Reviews, Admin |
| 404 page | `404.html` |

**Roles:** an admin sets roles in Admin → Team. *Coach* sees their classes and check-in; *staff* sees everything; only *admin* can change roles.

## Everyday staff tasks (Table Editor)

| To… | Open | Do |
|---|---|---|
| See today's court bookings | `bookings` | Sort by `starts_at` |
| Confirm a booking | `bookings` | Set `status` to `confirmed` |
| Activate a membership after payment | `memberships` | Set `status` to `active` |
| Add a class time | `batches` | Add a row (days like `{Mon,Wed}`, time like `18:00`) |
| Close a court for repairs | `courts` | Set `active` to false |
| Change court prices | `sports` | Edit `hourly_rate` |

## Next steps

1. **Stripe payments.** Take payment in the wizard, then mark the booking or membership paid automatically through the `payments` table.
2. **Admin dashboard.** Today's bookings, class lists, camp rosters and revenue on one page, for staff only.
3. **Reminders.** A text and email the day before each booking or class (uses the same function, on a schedule).
4. **Spam protection.** Add a Cloudflare Turnstile check before `submit_flow` once the site is public.
5. **Expire unpaid holds.** Once payments are live, release pending bookings that aren't paid within, say, 30 minutes.

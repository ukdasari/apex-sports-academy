# Apex Sports Academy website

Single-page website and member portal for an indoor badminton, pickleball and table tennis academy.

- `index.html` – the whole site (public pages, booking forms, member/coach/staff dashboard)
- `404.html`, `robots.txt`, `sitemap.xml` – static extras
- `supabase/` – database schema, feature SQL and the `payments` (Stripe) and `notify` (email/SMS, reminders) Edge Functions. Setup guide: [`supabase/README.md`](supabase/README.md)

Hosting: Cloudflare Pages (direct upload). Database, auth and functions: Supabase. Payments: Stripe (test mode). Email: Resend. SMS: Twilio.

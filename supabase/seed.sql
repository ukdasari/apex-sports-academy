-- =====================================================================
-- Apex Sports Academy — starting data (matches the website's sample content)
-- Run after schema.sql. Edit prices, courts, classes, camps and events
-- later in Supabase → Table Editor; the website picks changes up on reload.
-- =====================================================================

insert into public.sports (name, hourly_rate) values
  ('Badminton', 30), ('Pickleball', 28), ('Table tennis', 14);

insert into public.courts (sport, name)
  select 'Badminton', 'Badminton court ' || n from generate_series(1, 16) n;
insert into public.courts (sport, name)
  select 'Pickleball', 'Pickleball court ' || n from generate_series(1, 6) n;
insert into public.courts (sport, name)
  select 'Table tennis', 'Table ' || n from generate_series(1, 10) n;

insert into public.plans (id, name, description, monthly_price, features, popular, single_sport, sort) values
  ('single', 'Single sport', 'One sport of your choice', 69,
   array['Open play in one sport','Book courts 3 days ahead','10% off coaching'], false, true, 1),
  ('combo', 'Combo', 'All three sports', 119,
   array['Open play in every sport','Book courts 7 days ahead','15% off coaching and camps','Pro shop member pricing'], true, false, 2),
  ('family', 'Family', 'Up to 4 people at one address', 229,
   array['Combo access for the household','Book courts 7 days ahead','15% off coaching and camps','2 guest passes a month'], false, false, 3),
  ('junior', 'Junior', 'Players under 18', 55,
   array['Open play in one sport','Junior-only practice hours','10% off junior coaching'], false, true, 4);

insert into public.programs (id, sport, age_group, level, name, description, monthly_price) values
  ('b1','Badminton','Junior','Beginner','Junior Foundations','Grip, footwork, basic strokes and rules.',160),
  ('b2','Badminton','Junior','Intermediate','Junior Development','Smash, drop, net play and doubles tactics.',210),
  ('b3','Badminton','Junior','Advanced','Junior Competitive Squad','Tournament prep, fitness and match analysis.',290),
  ('b4','Badminton','Adult','Beginner','Adult Starter','Learn the strokes and play your first games.',140),
  ('b5','Badminton','Adult','Intermediate','Adult Doubles Clinic','Rotations, serve-return and rally tactics.',120),
  ('p1','Pickleball','Adult','Beginner','Pickleball 101','Dinks, serves, scoring and kitchen rules.',110),
  ('p2','Pickleball','Adult','Intermediate','Skill Builder 3.0–3.5','Third-shot drops, resets and stacking.',120),
  ('p3','Pickleball','Adult','Advanced','4.0+ Match Play','Pressure drills and coached point play.',130),
  ('p4','Pickleball','Junior','Beginner','Junior Pickleball','Fun intro to the fastest-growing sport.',90),
  ('t1','Table tennis','Junior','Beginner','First Rally','Grip, stance, forehand and backhand basics.',130),
  ('t2','Table tennis','Junior','Intermediate','Spin School','Loops, push, serve variation and footwork.',180),
  ('t3','Table tennis','Adult','Beginner','Adult Table Tennis Basics','Rally confidently and learn match rules.',100),
  ('t4','Table tennis','Adult','Advanced','Elite Squad','Robot sessions, tactics and league play.',200);

-- One batch per program to start; add more rows for extra time slots
insert into public.batches (id, program_id, days, start_time, capacity) values
  ('b1','b1','{Mon,Wed}','17:00',12),
  ('b2','b2','{Tue,Thu,Sat}','17:00',12),
  ('b3','b3','{Mon,Wed,Fri,Sun}','18:30',10),
  ('b4','b4','{Tue,Thu}','19:30',12),
  ('b5','b5','{Sat}','09:00',16),
  ('p1','p1','{Mon,Thu}','10:00',12),
  ('p2','p2','{Wed}','19:00',12),
  ('p3','p3','{Fri}','19:00',12),
  ('p4','p4','{Sat}','11:00',12),
  ('t1','t1','{Tue,Fri}','16:30',10),
  ('t2','t2','{Mon,Wed,Sat}','16:30',10),
  ('t3','t3','{Wed}','20:00',10),
  ('t4','t4','{Tue,Thu,Sun}','19:00',8);

insert into public.camps (id, name, dates_label, start_date, ages, full_price, half_price, capacity) values
  ('c1','Winter break badminton camp','Dec 22 – Jan 2','2026-12-22','Ages 6–16',349,219,30),
  ('c2','Table tennis spring camp','Mar 16 – Mar 20','2027-03-16','Ages 7–14',299,189,24),
  ('c3','Summer all-sports camp','Weekly from Jun 8','2027-06-08','Ages 6–16',279,179,40);

insert into public.events (id, name, event_date, details, fee, categories) values
  ('e1','Holiday doubles shootout','2026-12-13','Badminton · all levels',40,array['Men''s doubles','Women''s doubles','Mixed doubles']),
  ('e2','Pickleball round robin','2027-01-10','3.0 and 3.5 brackets',30,array['3.0 doubles','3.5 doubles']),
  ('e3','Junior table tennis open','2027-01-24','U11, U15 and U18',25,array['Under 11','Under 15','Under 18']),
  ('e4','Family fun night','2027-02-07','All sports · food and music',15,array['Per person']);

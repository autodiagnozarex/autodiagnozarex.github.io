# AUTODIAGNOZA.REX — porosi online + REX ADMIN

## Çfarë u shtua
- Formular porosie në vetë faqen (pa WhatsApp).
- Pagesë në dorëzim (Cash on Delivery).
- Ruajtje e porosive në Supabase.
- Panel privat `admin.html` me hyrje me email/fjalëkalim.
- Kërkesat e formularit të përputhshmërisë ruhen në tabelën `compatibility_requests`.

## Hapat për ta aktivizuar
1. Krijo projekt në https://supabase.com/ dhe ruaj URL-në e projektit.
2. Në Supabase > SQL Editor, ekzekuto të gjithë skedarin `supabase-schema.sql`.
3. Në Supabase > Project Settings > API, kopjo Project URL dhe anon/publishable key.
4. Hapi `supabase-config.js` dhe vendosi këto dy vlera:
   - `url`
   - `anonKey`
   Mos vendos kurrë `service_role` key në kodin e faqes.
5. Në Supabase > Authentication > Providers/Settings, çaktivizo public signups.
6. Në Supabase > Authentication > Users, krijo vetëm përdoruesin tënd admin me email/fjalëkalim.
7. Publiko të gjithë skedarët në GitHub Pages.

## Paneli
Pas publikimit, paneli do të jetë:
`https://autodiagnozarex.github.io/admin.html`

Hyr me email/fjalëkalimin që krijove në Supabase.

## Siguria
- RLS është aktiv.
- Vizitorët mund vetëm të dërgojnë porosi të reja.
- Vetëm përdoruesit e autentikuar mund t'i lexojnë dhe ndryshojnë porositë.
- Mos e aktivizo regjistrimin publik të përdoruesve.
- Mos vendos service_role key në `supabase-config.js`.

## Shënim
Kodi është gati për konfigurim, por porositë nuk do të ruhen realisht derisa të vendosësh URL/key dhe të ekzekutosh SQL-in në projektin tënd Supabase.

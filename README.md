# Adventi kalendárium – Egyszerű Öngyógyító Módszerek · Egészségfejlesztés

24 napos digitális adventi kalendárium. A felhasználó megadja a nevét és az e-mail címét, elfogadja az
Adatkezelési Tájékoztatót, majd e-mailben kapott belépő linkkel lép be. Az N. ablak december N-én nyílik
(budapesti idő szerint). Az időzárat a szerver ellenőrzi, így a böngészőből sem lehet előre kinyitni.

## Felépítés

| Fájl | Szerep |
|---|---|
| `public/` | A weboldal (HTML, CSS, JS, `logo.svg` – piros-kék yin-jang) |
| `api/config.js` | Supabase URL, anon kulcs és hogy ma hányadik ablakig lehet nyitni |
| `api/day.js` | Egy nap fájljai – csak belépett felhasználónak és csak az adott naptól |
| `api/privacy.js` | Az Adatkezelési Tájékoztató a `Data` bucketből (`/api/privacy?open=1` megnyitja) |
| `supabase/setup.sql` | `advent_users` tábla (név, e-mail, hozzájárulás ideje és verziója) |
| `supabase/002_marketing.sql` | Marketing / hírlevél hozzájárulás oszlopai (a setup.sql után futtatandó) |

A bucketek **privátok maradnak**: a fájlokat a szerver adja ki 1 óráig érvényes, aláírt linkkel.

## A napok tartalma (Supabase Storage)

Két külön, privát bucket:

```
Advent  (bucket)
  December1/   ← 1. nap
  December2/   ← 2. nap
  …
  December24/
Data    (bucket)
  Adatkezeles.pdf
```

Egy napi mappában bármennyi fájl lehet. Név szerinti sorrendben jelennek meg, ezért érdemes számmal
kezdeni őket (`1_kep.jpg`, `2_szoveg.txt`, `3_video.mp4`). A támogatott fájltípusok és megjelenésük:

- **kép** (jpg, png, webp, gif, svg): kép
- **videó** (mp4, webm, mov): lejátszó
- **hang** (mp3, m4a, wav): lejátszó
- **PDF**: beágyazva, megnyitás gombbal
- **.txt / .md**: formázott szöveg (`# Cím`, `**félkövér**`, `- felsorolás`, a linkek kattinthatók);
  UTF-8 és a régi Windows-os (ANSI) magyar kódolás is jó
- **.html**: formázott szöveg (a scriptek kiszűrve)
- **egyéb**: letöltés gomb

Ha egy mappa üres, a felhasználó a „hamarosan felkerül” üzenetet látja.

## Beállítás

### 1. Supabase

1. **SQL Editor** → illeszd be és futtasd le a `supabase/setup.sql`, majd a `supabase/002_marketing.sql` tartalmát.
2. **Authentication → Sign In / Providers → Email**: legyen bekapcsolva. Itt állítható a jelszavak
   minimális hossza (javasolt: 8) és a kiszivárgott jelszavak tiltása (*Prevent use of leaked passwords*).
3. **Authentication → URL Configuration**:
   - *Site URL*: a Vercel-cím, pl. `https://advent.vercel.app`
   - *Redirect URLs*: ugyanez, plusz helyi teszthez `http://localhost:3000`
4. **Authentication → Emails → Magic Link**: írd át magyarra a levelet, pl.:
   - Tárgy: `Belépés az adventi kalendáriumba`
   - Szöveg: `<h2>Szia!</h2><p>Kattints ide a belépéshez: <a href="{{ .ConfirmationURL }}">Kinyitom a kalendáriumot</a></p>`
   - Ugyanezt állítsd be a **Confirm signup** sablonnál is: az első belépéskor ez a levél megy ki.
5. ⚠️ **Saját SMTP kell!** A Supabase beépített levelezője óránként csak néhány levelet küld, és
   csak a projekt csapattagjainak. Egy Facebook-közönségnek ez nem elég. Állíts be egy saját SMTP-t
   (**Authentication → Emails → SMTP Settings**), pl. Brevo, Resend vagy a tárhelyed SMTP-je, majd
   emeld meg a küldési limitet (**Authentication → Rate Limits**).

### 2. Vercel

1. Töltsd fel a mappát egy GitHub repóba, majd a Vercelen: **Add New → Project → Import**.
   Framework: *Other*, Build Command: üres, Output Directory: `public`.
2. **Settings → Environment Variables** (lásd `.env.example`):

   | Név | Érték |
   |---|---|
   | `SUPABASE_URL` | Supabase → Project Settings → API → Project URL |
   | `SUPABASE_ANON_KEY` | anon / publishable kulcs |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role / secret kulcs (**titkos, csak itt!**) |
   | `SUPABASE_BUCKET` | a napok bucketje: `Advent` (ha nincs megadva, ez az alapértelmezés) |
   | `ADVENT_YEAR` | `2026` |

3. **Deploy** (vagy Redeploy, ha a változókat utólag adtad meg).

### 3. CAPTCHA (Cloudflare Turnstile) – robotok elleni védelem

**A sorrend fontos!** Ha a Supabase-ben előbb kapcsolod be, mint ahogy az oldalon megjelenik az
ellenőrzés, senki sem tud belépni.

1. **Cloudflare** (ingyenes fiók: dash.cloudflare.com) → **Turnstile → Add widget**
   - Widget name: `Adventi kalendárium`
   - Hostname: `advent-eom.vercel.app`
   - Widget mode: **Managed**
   - Létrehozás után kapsz egy **Site Key**-t (nyilvános) és egy **Secret Key**-t (titkos).
2. **Vercel → Settings → Environment Variables**: `TURNSTILE_SITE_KEY` = a *Site Key* → **Redeploy**.
3. Ellenőrizd, hogy a belépő képernyőn a gomb fölött megjelent az ellenőrzés (zöld pipa).
4. **Supabase → Authentication → Attack Protection → Enable Captcha protection**:
   Provider: **Turnstile by Cloudflare**, Secret Key: a *Secret Key* → **Save**.

Kikapcsolás fordított sorrendben: előbb a Supabase-ben, utána töröld a `TURNSTILE_SITE_KEY`-t.
A Cloudflare a belépő képernyőn technikai adatokat (pl. IP-cím) dolgoz fel; ezt az Adatkezelési
Tájékoztatóban is érdemes feltüntetni.

### Helyi teszt

```
npm install
npx vercel dev
```

Előbb hozz létre egy `.env.local` fájlt a `.env.example` alapján. Egy későbbi napot az
`ADVENT_TEST_DATE=2026-12-24` változóval próbálhatsz ki. Élesben ezt **ne** állítsd be!

## Adatkezelés

- Az `advent_users` táblába kerül a név, az e-mail cím, az elfogadás időpontja és a tájékoztató
  verziója (fájlnév és módosítási idő). Ez igazolja a hozzájárulást.
- Felhasználó törlése: **Authentication → Users → Delete user**. Ilyenkor a táblából is automatikusan
  törlődik a sora.
- **Marketing / hírlevél hozzájárulás** (nem kötelező jelölőnégyzet): a `marketing_consent` és a
  `marketing_consent_at` oszlop rögzíti. Beállítás: futtasd le a `supabase/002_marketing.sql`-t.
  Hírlevelet **csak** azoknak küldj, akiknél `marketing_consent = true`, és minden levélben legyen
  leiratkozási lehetőség. Lista: `select name, email, marketing_consent_at from advent_users where marketing_consent;`
- Exportálás: **Table Editor → advent_users → Export to CSV** (szűrd `marketing_consent = true`-ra).
  Az Adatkezelési Tájékoztatónak a marketing célú adatkezelésre is ki kell terjednie.
- Az oldal nem használ külső betűtípust vagy követőkódot. Egyetlen külső forrása a Supabase JS
  könyvtár (jsDelivr CDN).

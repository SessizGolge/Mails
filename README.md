# Yılbaşı Mektupları (Mails)

GitHub Pages + Supabase ile çalışan anonim yılbaşı mektup sitesi.

## Kurulum (sırayla)

### 1) Supabase (PersonalMails projesi)
1. Dashboard → **SQL Editor** → New query → `supabase/schema.sql` içeriğini yapıştır → **Run**.
2. **Project Settings → API**: `Project URL` ve `anon public` anahtarını kopyala → `js/config.js` içindeki
   `SUPABASE_URL` ve `SUPABASE_ANON_KEY` alanlarına yaz. (anon key herkese açık olabilir, veriyi RLS korur.
   `service_role` anahtarını ASLA `js/` içine koyma.)

### 2) Yazar e-postaları (.env > MAILS)
1. `.env` dosyasında `MAILS=` satırını yazarların Google adresleriyle değiştir (virgülle ayır).
2. Termux'ta proje klasöründe: `bash tools/seed-authors.sh`
   - `supabase/seed_authors.sql` üretir → SQL Editor'de çalıştırabilirsin.
   - `.env` içine `SUPABASE_URL` ve `SUPABASE_SERVICE_KEY` de yazarsan adresleri doğrudan Supabase'e kaydeder.

### 3) Google ile giriş
1. Google Cloud Console → APIs & Services → Credentials → **OAuth client ID** (Web application).
   - Authorized redirect URI: `https://<PROJE-REF>.supabase.co/auth/v1/callback`
2. Supabase → **Authentication → Providers → Google** → aç, Client ID ve Secret'ı yapıştır.
3. Supabase → **Authentication → URL Configuration**:
   - Site URL: `https://<github-kullanici>.github.io/Mails/`
   - Redirect URLs: aynı adres + test için `http://localhost:8000/`

### 4) GitHub Pages
```
cd /storage/emulated/0/GithubProjects/Mails
git init && git add . && git commit -m "ilk surum"
git branch -M main
git remote add origin https://github.com/<kullanici>/Mails.git
git push -u origin main
```
Repo → Settings → Pages → Source: `main` / `(root)`.

### 5) Arkaplan (çizimler)
`assets/bg-mobile.jpg` (9:16) ve `assets/bg-desktop.jpg` (16:9) dosyalarını koy; site otomatik kullanır.
Dosyalar yokken kodla çizilen gece manzarası görünür.

## Güvenlik özeti
- Herkes mektup **yazabilir**, sadece `authors` tablosundaki Google hesapları **okuyabilir** (RLS).
- `.env` ve `supabase/seed_authors.sql` `.gitignore` içinde, GitHub'a gitmez.
- Mektup stilleri sadece izinli seçeneklerle çizilir, metinler `textContent` ile yazılır.

## Yerelde test
`python3 -m http.server 8000` → tarayıcıda `http://localhost:8000/`

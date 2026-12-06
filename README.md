# Yılbaşı Mektupları (Mails)

GitHub Pages + Supabase ile çalışan mektuplaşma sitesi. Herkes Google ile hesap açar,
arkadaşlarına ya da rastgele biriyle eşleşerek mektup yazar.

## Özellikler
- Sadece Google girişi; ilk girişte kullanıcı adı seçilir.
- **Gelen / Rastgele / Giden / Arkadaşlar** sekmeleri.
- **Rastgele mektup:** gönderdiğin mektup rastgele birinin "Rastgele" sekmesine düşer; cevap yazılabilir,
  profil fotoğrafına dokunup arkadaşlık isteği gönderilebilir.
- **Arkadaşlık:** profil linki (`?ekle=KOD`) ile ya da mektuptan istek; kabul / reddet / çıkar.
  Arkadaşlar arasında anonimlik yoktur.
- **Profil ayarları:** fotoğraf, kullanıcı adı, Instagram/TikTok, **Anonim** (arkadaş olmayanlara anonim görünür),
  **Bildirimler** (varsayılan kapalı; açıkken site kapalıyken bile Web Push ile gelir).
- Mektup yazma penceresi iki sayfalı: **İçerik** / **Tasarım** (kaydırmalı geçiş).
- Mektup stilleri: kağıt, mürekkep, **zarf rengi**, yazı tipi, mühür, çerçeve. Kağıt / mürekkep / zarf renkleri
  hazır renklerden ya da **renk paletinden** (ozel renk) seçilebilir.
- Giden kutusundan silinen mektup, alıcının kutusundan da **canlı** olarak kalkar (gelen kutusundan silmek sadece kendi kopyanı gizler).

## Kurulum

### 1) Supabase
1. SQL Editor'e `supabase/schema.sql` içeriğini yapıştırıp çalıştır (tekrar çalıştırmak güvenli),
   ya da Termux'ta: `node tools/supabase-sql.mjs` (`.env` içinde `SUPABASE_ACCESS_TOKEN=sbp_...` gerekir).
2. `js/config.js` içine `SUPABASE_URL` ve `SUPABASE_ANON_KEY` (publishable) yaz. `service_role` anahtarını ASLA koyma.
3. Test: `node tools/supabase-sql.mjs supabase/tests/smoke.sql` → sonunda bilerek hata verip her şeyi geri alır,
   sonuçlar hata mesajındaki `SMOKE_RESULT` içinde görünür.

### 1b) Bildirimler (Web Push)
- `.env` içinde `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `PUSH_SHARED_SECRET` olmalı; public anahtar `js/config.js` içinde de durur.
- Kurulum / güncelleme: `node tools/push-setup.mjs` (secret'ları yazar, `push` Edge Function'ını deploy eder, `push_config`'i doldurur).
- Akış: mektup/istek olayı `events`'e düşer → tetikleyici (pg_net) Edge Function'ı çağırır → cihazlara şifreli push gider.
  Bildirimde kimlik bilgisi yoktur; sadece "yeni mektup / rastgele mektup / arkadaşlık isteği" metni gösterilir.
- Test: `node tools/supabase-sql.mjs supabase/tests/push.sql` (ayrıca `counter.sql`: canlı sayaç, `delete.sql`: giden kutusundan silme). Profil ayarlarında "Test bildirimi gönder" düğmesi de var.
- iPhone: Safari'de siteyi **Ana Ekrana ekle** yapıp oradan açmak gerekir (iOS 16.4+).

### 2) Google ile giriş
1. Google Cloud Console → OAuth client ID (Web). Redirect URI: `https://<PROJE-REF>.supabase.co/auth/v1/callback`
2. Supabase → Authentication → Providers → Google → Client ID/Secret.
3. Authentication → URL Configuration: Site URL `https://sessizgolge.github.io/Mails/`, aynı adres Redirect URLs'e de eklenir.

### 3) GitHub Pages
Repo → Settings → Pages → Source: `main` / `(root)`.

### 4) Arkaplan (çizimler)
`assets/bg-mobile.jpg` (9:16) ve `assets/bg-desktop.jpg` (16:9). Yokken kodla çizilen gece manzarası görünür.

## Gizlilik / güvenlik
- `letters`, `profiles`, `friendships` tablolarına tarayıcı doğrudan erişemez; her şey `security definer` RPC'lerden geçer.
  Anonim göndericinin gerçek kimliği tarayıcıya hiç gönderilmez (`_who()` maskeler).
- Oran sınırı: 10 dakikada 8 mektup, günde 20 rastgele mektup.
- `.env` git'e girmez. Erişim token'ını iş bitince sil.
- Metinler `textContent` ile yazılır; CSP açıktır.

## Yerelde test
`python3 -m http.server 8000` → `http://localhost:8000/`

## Günlük
Yapılan her değişiklik `PROGRESS.txt` dosyasına yazılır.

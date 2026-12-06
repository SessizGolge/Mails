// ---------------------------------------------------------------
// Site ayarlari. Burada GIZLI anahtar YOK; anon key herkese acik olacak
// sekilde tasarlanmistir (veriyi RLS kurallari korur, bkz. supabase/schema.sql).
// ---------------------------------------------------------------
window.APP_CONFIG = {
  // Supabase > Project Settings > API
  SUPABASE_URL: "https://zzuogshxkzbttfslrvgt.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_NQlRqV3Ubn5WJptIFacbPw_EpkOtU6V",

  // Wattpad hikayesinin linki
  WATTPAD_URL: "https://www.wattpad.com/",

  // Cizimler bitince bu iki dosyayi assets/ icine koy.
  // Dosya yoksa kodla cizilen gece manzarasi kullanilir.
  BG_MOBILE: "assets/bg-mobile.jpg",   // 9:16
  BG_DESKTOP: "assets/bg-desktop.jpg", // 16:9

  // Web Push (acik anahtar herkese acik olabilir; ozel anahtar sadece Supabase secret'inda)
  VAPID_PUBLIC_KEY: "BDNYNofu7fHwMRC9zc_-VoIiBg83e521QzbBCm6nL64edT4MnsNdx2kXZCXRAhG6O-2rmPvpEB4mIRUgiEpuq2c",

  MAX_NAME: 40,
  MAX_MESSAGE: 2000
};

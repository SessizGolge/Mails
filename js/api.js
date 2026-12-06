// ---------------------------------------------------------------
// api.js - Supabase RPC sarmalayicilari ve hata cevirileri.
// Veriye dogrudan tablo uzerinden degil, sadece sunucudaki guvenli
// fonksiyonlar (supabase/schema.sql) uzerinden erisilir.
// ---------------------------------------------------------------
(function () {
  "use strict";
  const M = window.Mails;
  if (!M) return;
  const sb = M.sb;

  const ERR = {
    not_authenticated: "Önce giriş yapmalısın.",
    no_profile: "Önce profilini oluşturmalısın.",
    profile_exists: "Profilin zaten var.",
    username_taken: "Bu kullanıcı adı alınmış, başka bir tane dene.",
    username_invalid: "Kullanıcı adı 3-20 karakter olmalı; harf, rakam, _ ve . kullanabilirsin.",
    invalid_profile: "Profil bilgilerinden biri geçersiz.",
    invalid_avatar: "Profil fotoğrafı geçersiz.",
    invalid_message: "Mektup 1 ile 2000 karakter arasında olmalı.",
    invalid_style: "Mektup stili geçersiz.",
    invalid_target: "Alıcı geçersiz.",
    not_friends: "Bu kişiyle arkadaş değilsiniz.",
    rate_limit: "Çok hızlı gönderiyorsun, biraz bekle.",
    random_limit: "Bugünlük rastgele mektup hakkın doldu, yarın tekrar dene.",
    no_candidates: "Şu an eşleşecek kimse yok. Biraz sonra tekrar dene.",
    not_found: "Bulunamadı ya da artık geçerli değil.",
    self: "Kendine arkadaşlık isteği gönderemezsin.",
    too_many_requests: "Çok fazla bekleyen isteğin var.",
    invalid_subscription: "Bildirim kaydı geçersiz.",
    no_backend: "Supabase ayarları yapılmamış (js/config.js)."
  };

  function errText(e) {
    const m = e && e.message ? String(e.message) : "";
    if (Object.prototype.hasOwnProperty.call(ERR, m)) return ERR[m];
    return "Bir şeyler ters gitti, tekrar dene.";
  }

  async function rpc(name, args) {
    if (!sb) return { error: { message: "no_backend" } };
    try {
      const r = await sb.rpc(name, args || {});
      if (r.error) return { error: r.error };
      return { data: r.data };
    } catch (e) {
      return { error: e };
    }
  }

  M.api = {
    errText: errText,
    rpc: rpc,
    myProfile: function () { return rpc("get_my_profile"); },
    claimProfile: function (username) { return rpc("claim_profile", { p_username: username }); },
    updateProfile: function (p) {
      return rpc("update_my_profile", {
        p_username: p.username, p_avatar_path: p.avatar_path || "",
        p_instagram: p.instagram || "", p_tiktok: p.tiktok || "",
        p_anonymous: !!p.anonymous, p_notifications: !!p.notifications
      });
    },
    lookupCode: function (code) { return rpc("lookup_profile_by_code", { p_code: code }); },
    requestByCode: function (code) { return rpc("friend_request_by_code", { p_code: code }); },
    requestFromLetter: function (id) { return rpc("friend_request_from_letter", { p_letter_id: id }); },
    respondRequest: function (id, accept) { return rpc("respond_friend_request", { p_id: id, p_accept: !!accept }); },
    cancelRequest: function (id) { return rpc("cancel_friend_request", { p_id: id }); },
    removeFriend: function (friendId) { return rpc("remove_friend", { p_friend_id: friendId }); },
    friends: function () { return rpc("my_friends"); },
    requests: function () { return rpc("my_friend_requests"); },
    sendLetter: function (to, friendId, message, style) {
      return rpc("send_letter", { p_to: to, p_friend_id: friendId || null, p_message: message, p_style: style });
    },
    replyLetter: function (id, message, style) {
      return rpc("reply_letter", { p_letter_id: id, p_message: message, p_style: style });
    },
    inbox: function (kind) { return rpc("inbox", { p_kind: kind || null, p_limit: 200 }); },
    outbox: function () { return rpc("outbox", { p_limit: 200 }); },
    markRead: function (ids) { return rpc("mark_read", { p_ids: ids }); },
    deleteLetters: function (ids, box) { return rpc("delete_letters", { p_ids: ids, p_box: box }); },
    counts: function () { return rpc("my_counts"); },
    savePush: function (endpoint, p256dh, auth) {
      return rpc("save_push_subscription", { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth });
    },
    testPush: function () { return rpc("test_push"); },
    removePush: function (endpoint) { return rpc("remove_push_subscription", { p_endpoint: endpoint }); }
  };
})();

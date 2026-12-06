-- =====================================================================
-- DUMAN TESTI: anonimlik, arkadaslik, yetkiler. Hicbir veri birakmaz:
-- sonunda bilerek hata firlatip her seyi geri alir; sonuc hata mesajinda gorunur.
-- Calistir: node tools/supabase-sql.mjs supabase/tests/smoke.sql
-- =====================================================================
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid();
  res jsonb := '{}'::jsonb; j jsonb; ib jsonb; ic jsonb; ia jsonb;
  recip uuid; other uuid; lid uuid; req uuid; n int; last_err text;
begin
  insert into auth.users (id, email, aud, role) values
    (a, 'a-smoke@example.test', 'authenticated', 'authenticated'),
    (b, 'b-smoke@example.test', 'authenticated', 'authenticated'),
    (c, 'c-smoke@example.test', 'authenticated', 'authenticated');

  execute 'set local role authenticated';

  -- 1) profiller
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.claim_profile('alice_t');
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform public.claim_profile('bob_t');
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  perform public.claim_profile('carol_t');
  begin
    perform public.update_my_profile('Alice_T', null, null, null, null, null);
    res := res || jsonb_build_object('1_dup_username', 'ENGELLENMEDI!');
  exception when others then
    res := res || jsonb_build_object('1_dup_username', sqlerrm);
  end;
  begin
    perform public.update_my_profile('anonim', null, null, null, null, null);
    res := res || jsonb_build_object('1b_reserved', 'ENGELLENMEDI!');
  exception when others then
    res := res || jsonb_build_object('1b_reserved', sqlerrm);
  end;

  -- 2) rastgele mektup: alici kim olursa olsun gonderen "Anonim" gorunmeli
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  j := public.send_letter('random', null, 'merhaba yabanci', '{}'::jsonb);
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  ib := public.inbox('random');
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  ic := public.inbox('random');
  recip := case when jsonb_array_length(ib) > 0 then b else c end;
  other := case when recip = b then c else b end;
  res := res || jsonb_build_object(
    '2_inbox_who', (case when recip = b then ib else ic end) -> 0 -> 'who',
    '2_other_inbox_empty', jsonb_array_length(case when recip = b then ic else ib end) = 0,
    '2_alice_name_leaked', position('alice' in (ib::text || ic::text)) > 0,
    '2_sender_id_leaked', position(a::text in (ib::text || ic::text)) > 0);
  lid := ((case when recip = b then ib else ic end) -> 0 ->> 'id')::uuid;

  -- 3) cevap: gonderenin gelen kutusuna duser, cevaplayan da anonim kalir
  perform set_config('request.jwt.claims', json_build_object('sub', recip, 'role', 'authenticated')::text, true);
  j := public.reply_letter(lid, 'cevap geldi', '{}'::jsonb);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  ia := public.inbox('random');
  res := res || jsonb_build_object('3_alice_inbox_who', ia -> 0 -> 'who', '3_counts_alice', public.my_counts());

  -- 4) arkadaslik: mektuptan istek -> kabul -> kimlikler acilir
  perform set_config('request.jwt.claims', json_build_object('sub', recip, 'role', 'authenticated')::text, true);
  res := res || jsonb_build_object('4_request_status', public.friend_request_from_letter(lid));
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  j := public.my_friend_requests();
  req := (j -> 'incoming' -> 0 ->> 'id')::uuid;
  res := res || jsonb_build_object('4_incoming_who', j -> 'incoming' -> 0 -> 'who');
  perform public.respond_friend_request(req, true);
  res := res || jsonb_build_object('4_alice_friends_count', jsonb_array_length(public.my_friends()));
  perform set_config('request.jwt.claims', json_build_object('sub', recip, 'role', 'authenticated')::text, true);
  res := res || jsonb_build_object('4_recip_inbox_who_after', public.inbox('random') -> 0 -> 'who');

  -- 5) direkt mektup: arkadasa gider, arkadas olmayana gitmez
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  j := public.send_letter('friend', recip, 'arkadasa mektup', '{}'::jsonb);
  begin
    perform public.send_letter('friend', other, 'arkadas degil', '{}'::jsonb);
    res := res || jsonb_build_object('5_non_friend', 'ENGELLENMEDI!');
  exception when others then
    res := res || jsonb_build_object('5_non_friend', sqlerrm);
  end;
  perform set_config('request.jwt.claims', json_build_object('sub', recip, 'role', 'authenticated')::text, true);
  res := res || jsonb_build_object('5_direct_inbox_who', public.inbox('direct') -> 0 -> 'who');

  -- 6) tablolara dogrudan erisim kapali mi
  begin
    perform count(*) from public.letters;
    res := res || jsonb_build_object('6_letters_direct', 'ACIK!');
  exception when others then res := res || jsonb_build_object('6_letters_direct', sqlerrm); end;
  begin
    perform count(*) from public.profiles;
    res := res || jsonb_build_object('6_profiles_direct', 'ACIK!');
  exception when others then res := res || jsonb_build_object('6_profiles_direct', sqlerrm); end;
  begin
    perform count(*) from public.friendships;
    res := res || jsonb_build_object('6_friendships_direct', 'ACIK!');
  exception when others then res := res || jsonb_build_object('6_friendships_direct', sqlerrm); end;
  begin
    perform public._who(a, b);
    res := res || jsonb_build_object('6_internal_fn', 'ACIK!');
  exception when others then res := res || jsonb_build_object('6_internal_fn', sqlerrm); end;

  -- 7) giris yapmamis (anon) kullanici
  execute 'reset role';
  execute 'set local role anon';
  perform set_config('request.jwt.claims', '', true);
  begin
    perform public.send_letter('random', null, 'anon', '{}'::jsonb);
    res := res || jsonb_build_object('7_anon_send', 'ACIK!');
  exception when others then res := res || jsonb_build_object('7_anon_send', sqlerrm); end;
  res := res || jsonb_build_object('7_anon_counter_ok', public.letter_writer_count() >= 1);

  -- 8) hiz siniri (10 dakikada 8 mektup)
  execute 'reset role';
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  n := 0; last_err := 'LIMIT_YOK!';
  begin
    for i in 1..12 loop
      perform public.send_letter('friend', recip, 'spam ' || i, '{}'::jsonb);
      n := n + 1;
    end loop;
  exception when others then last_err := sqlerrm; end;
  res := res || jsonb_build_object('8_sent_before_limit', n, '8_limit_error', last_err);

  -- 9) bildirim olaylari (kimlik bilgisi icermez)
  execute 'reset role';
  res := res || jsonb_build_object('9_events', (
    select coalesce(jsonb_object_agg(kind, cnt), '{}'::jsonb)
    from (select kind, count(*) cnt from public.events where user_id in (a, b, c) group by kind) s));
  res := res || jsonb_build_object('10_legacy_table_exists', to_regclass('public.letters_legacy') is not null);

  raise exception 'SMOKE_RESULT %', jsonb_pretty(res);
end $$;

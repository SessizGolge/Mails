-- PUSH TESTI: abonelik kaydi, 5 cihaz siniri, tetikleyicinin hata vermemesi, bildirim kapaninca temizlik.
-- Veri birakmaz (sonda bilerek hata verip geri alir). Calistir: node tools/supabase-sql.mjs supabase/tests/push.sql
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  res jsonb := '{}'::jsonb; n int; i int; bad text;
begin
  insert into auth.users (id, email, aud, role) values
    (a, 'a-push@example.test', 'authenticated', 'authenticated'),
    (b, 'b-push@example.test', 'authenticated', 'authenticated');
  execute 'set local role authenticated';

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.claim_profile('push_a');
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform public.claim_profile('push_b');

  -- b: bildirimleri ac + 7 cihaz kaydet (en fazla 5 kalmali)
  perform public.update_my_profile('push_b', null, null, null, true, true);
  for i in 1..7 loop
    perform public.save_push_subscription('https://push.example.test/' || i, 'p256dh' || i, 'auth' || i);
  end loop;
  begin
    perform public.save_push_subscription('http://kotu', 'x', 'y');
    res := res || jsonb_build_object('invalid_endpoint', 'ENGELLENMEDI!');
  exception when others then res := res || jsonb_build_object('invalid_endpoint', sqlerrm); end;

  -- a, b'ye mektup atar -> tetikleyici calisir, hata vermemeli
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  begin
    perform public.send_letter('random', null, 'merhaba', '{}'::jsonb);
    res := res || jsonb_build_object('letter_with_push_trigger', 'ok');
  exception when others then res := res || jsonb_build_object('letter_with_push_trigger', sqlerrm); end;

  -- istemci tabloya dogrudan erisemez
  begin
    perform 1 from public.push_subscriptions;
    res := res || jsonb_build_object('direct_table', 'ERISILEBILDI!');
  exception when others then res := res || jsonb_build_object('direct_table', sqlerrm); end;
  begin
    perform 1 from public.push_config;
    res := res || jsonb_build_object('config_table', 'ERISILEBILDI!');
  exception when others then res := res || jsonb_build_object('config_table', sqlerrm); end;

  -- b bildirimi kapatir -> tum cihaz kayitlari silinir
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  execute 'reset role';
  res := res || jsonb_build_object('subs_before_off', (select count(*) from public.push_subscriptions where user_id = b));
  execute 'set local role authenticated';
  perform public.update_my_profile('push_b', null, null, null, true, false);
  execute 'reset role';
  res := res || jsonb_build_object('subs_after_off', (select count(*) from public.push_subscriptions where user_id = b));

  raise exception 'PUSH_RESULT %', jsonb_pretty(res);
end $$;

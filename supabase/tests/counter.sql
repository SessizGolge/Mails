-- SAYAC TESTI: yeni yazar -> 'stats' kanalina yayin; ayni kisinin 2. mektubu -> yayin yok; test_push siniri.
-- Veri birakmaz. Calistir: node tools/supabase-sql.mjs supabase/tests/counter.sql
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  res jsonb := '{}'::jsonb; m0 int; m1 int; m2 int;
begin
  insert into auth.users (id, email, aud, role) values
    (a, 'a-cnt@example.test', 'authenticated', 'authenticated'),
    (b, 'b-cnt@example.test', 'authenticated', 'authenticated');
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.claim_profile('cnt_a');
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform public.claim_profile('cnt_b');

  execute 'reset role';
  select count(*) into m0 from realtime.messages where topic = 'stats';
  execute 'set local role authenticated';

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.send_letter('random', null, 'bir', '{}'::jsonb);
  execute 'reset role';
  select count(*) into m1 from realtime.messages where topic = 'stats';
  execute 'set local role authenticated';

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.send_letter('random', null, 'iki', '{}'::jsonb);
  execute 'reset role';
  select count(*) into m2 from realtime.messages where topic = 'stats';
  execute 'set local role authenticated';

  res := res || jsonb_build_object('yeni_yazar_yayin', m1 - m0, 'ayni_yazar_ikinci_mektup_yayin', m2 - m1);

  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform public.test_push();
  begin
    perform public.test_push();
    res := res || jsonb_build_object('test_push_siniri', 'ENGELLENMEDI!');
  exception when others then res := res || jsonb_build_object('test_push_siniri', sqlerrm); end;

  raise exception 'COUNTER_RESULT %', jsonb_pretty(res);
end $$;

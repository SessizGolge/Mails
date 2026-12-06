-- SILME TESTI: giden kutusundan silinen mektup aliciden de silinir + aliciya 'letter_deleted' olayi duser;
-- gelen kutusundan silme gonderenin kopyasini silmez; baskasinin mektubu silinemez; yeni stil alanlari saklanir.
-- Veri birakmaz (sonunda bilerek hata firlatir). Calistir: node tools/supabase-sql.mjs supabase/tests/delete.sql
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
  res jsonb := '{}'::jsonb; j jsonb; lid uuid; lid2 uuid; n int; ev jsonb;
  sty jsonb := '{"paper":"krem","ink":"auto","font":"el","stamp":"x","border":"yok","env":"mor","pc":"#aabbcc","ic":"#112233","ec":"#445566"}'::jsonb;
begin
  insert into auth.users (id, email, aud, role) values
    (a, 'a-del@example.test', 'authenticated', 'authenticated'),
    (b, 'b-del@example.test', 'authenticated', 'authenticated');
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  perform public.claim_profile('del_a');
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  perform public.claim_profile('del_b');

  execute 'reset role';
  insert into public.friendships (user_low, user_high, requested_by, status, via)
    values (least(a, b), greatest(a, b), a, 'accepted', 'link');
  execute 'set local role authenticated';

  -- 1) a -> b mektup (yeni stil alanlari saklanmali)
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  j := public.send_letter('friend', b, 'merhaba b', sty);
  lid := (j ->> 'id')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  j := public.inbox('direct');
  res := res || jsonb_build_object('1_b_inbox_adet', jsonb_array_length(j), '1_stil_korundu', (j -> 0 -> 'style') = sty);

  -- 2) b baskasinin (a'nin) mektubunu giden kutusu olarak silemez
  n := public.delete_letters(array[lid], 'out');
  res := res || jsonb_build_object('2_baskasi_siler', n, '2_mektup_duruyor', jsonb_array_length(public.inbox('direct')) = 1);

  -- 3) a giden kutusundan siler -> b'den de kalkar, b'ye olay duser
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  n := public.delete_letters(array[lid], 'out');
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  res := res || jsonb_build_object('3_silinen', n, '3_b_inbox_adet', jsonb_array_length(public.inbox('direct')),
                                   '3_b_sayac', public.my_counts() -> 'direct');
  execute 'reset role';
  select jsonb_agg(jsonb_build_object('kind', kind, 'ref', ref)) into ev from public.events where user_id = b and kind = 'letter_deleted';
  res := res || jsonb_build_object('3_b_olay', ev, '3_olay_id_dogru', coalesce(ev -> 0 -> 'ref' ? lid::text, false));
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  res := res || jsonb_build_object('3_a_outbox_adet', jsonb_array_length(public.outbox()));

  -- 4) b gelen kutusundan silerse a'nin giden kutusunda kalir
  j := public.send_letter('friend', b, 'ikinci', '{}'::jsonb);
  lid2 := (j ->> 'id')::uuid;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  n := public.delete_letters(array[lid2], 'in');
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  res := res || jsonb_build_object('4_b_siler', n, '4_a_outbox_adet', jsonb_array_length(public.outbox()));

  -- 5) gecersiz kutu
  begin
    perform public.delete_letters(array[lid2], 'x');
    res := res || jsonb_build_object('5_gecersiz_kutu', 'ENGELLENMEDI!');
  exception when others then res := res || jsonb_build_object('5_gecersiz_kutu', sqlerrm); end;

  raise exception 'DELETE_RESULT %', jsonb_pretty(res);
end $$;

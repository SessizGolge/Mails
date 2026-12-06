-- =====================================================================
-- MAILS v2 - Supabase sema (herkes hesap acar, herkes herkese mektup atar)
-- Supabase Dashboard > SQL Editor > New query > hepsini yapistir > Run
-- Tekrar calistirmak guvenlidir (idempotent). v1'den (author sistemi)
-- gelen veritabanini da tasir: eski mektuplar letters_legacy'ye alinir.
--
-- GIZLILIK ILKESI: letters ve friendships tablolarina istemci dogrudan
-- ERISEMEZ. Her sey security definer RPC fonksiyonlari uzerinden gecer;
-- boylece anonim gondericinin kimligi tarayiciya hic gonderilmez.
-- =====================================================================

-- ---------- 0) ESKI (v1) SISTEMI KENARA AL ----------
do $$
begin
  if to_regclass('public.letters') is not null
     and not exists (select 1 from information_schema.columns
                     where table_schema = 'public' and table_name = 'letters' and column_name = 'recipient_id')
  then
    alter table public.letters rename to letters_legacy;
  end if;
end $$;

do $$
begin
  if to_regclass('public.letters_legacy') is not null then
    drop policy if exists "herkes mektup yazabilir" on public.letters_legacy;
    drop policy if exists "sadece yazarlar okuyabilir" on public.letters_legacy;
    drop policy if exists "sadece yazarlar silebilir" on public.letters_legacy;
    drop trigger if exists letters_guard_trg on public.letters_legacy;
    revoke all on public.letters_legacy from anon, authenticated;
    alter table public.letters_legacy enable row level security;
    begin
      alter publication supabase_realtime drop table public.letters_legacy;
    exception when others then null;
    end;
  end if;
end $$;

drop function if exists public.is_author();
drop function if exists public.letters_guard();
drop table if exists public.letter_rate;
-- authors tablosu (e-posta listesi) artik kullanilmiyor; veri silinmedi, kimse erisemiyor.
do $$
begin
  if to_regclass('public.authors') is not null then
    revoke all on public.authors from anon, authenticated;
  end if;
end $$;

-- ---------- 1) PROFILLER ----------
create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  username      text not null,
  avatar_path   text,
  instagram     text,
  tiktok        text,
  anonymous     boolean not null default true,
  notifications boolean not null default false,
  friend_code   text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  created_at    timestamptz not null default now(),
  constraint profiles_username_fmt check (username ~ '^[A-Za-z0-9ÇĞİÖŞÜçğıöşü_.]{3,20}$'),
  constraint profiles_username_reserved check (lower(username) not in ('anonim', 'anonymous', 'admin', 'mektuplar', 'destek')),
  constraint profiles_instagram_fmt check (instagram is null or instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  constraint profiles_tiktok_fmt check (tiktok is null or tiktok ~ '^[A-Za-z0-9._]{1,30}$'),
  constraint profiles_avatar_fmt check (avatar_path is null or (char_length(avatar_path) <= 120 and avatar_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]+$'))
);
create unique index if not exists profiles_username_lower_idx on public.profiles (lower(username));
alter table public.profiles enable row level security;
revoke all on public.profiles from anon, authenticated;
-- Dogrudan erisim yok; her sey RPC ile.

-- ---------- 2) ARKADASLIK ----------
create table if not exists public.friendships (
  id           uuid primary key default gen_random_uuid(),
  user_low     uuid not null references public.profiles (id) on delete cascade,
  user_high    uuid not null references public.profiles (id) on delete cascade,
  requested_by uuid not null references public.profiles (id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending', 'accepted')),
  via          text not null default 'link' check (via in ('link', 'letter')),
  created_at   timestamptz not null default now(),
  constraint friendships_order check (user_low < user_high),
  constraint friendships_requester check (requested_by in (user_low, user_high)),
  unique (user_low, user_high)
);
create index if not exists friendships_high_idx on public.friendships (user_high);
alter table public.friendships enable row level security;
revoke all on public.friendships from anon, authenticated;

-- ---------- 3) MEKTUPLAR ----------
create table if not exists public.letters (
  id                   uuid primary key default gen_random_uuid(),
  sender_id            uuid not null references public.profiles (id) on delete cascade,
  recipient_id         uuid not null references public.profiles (id) on delete cascade,
  kind                 text not null check (kind in ('direct', 'random')),
  reply_to             uuid references public.letters (id) on delete set null,
  message              text not null check (char_length(btrim(message)) between 1 and 2000),
  style                jsonb not null default '{}'::jsonb
                       check (jsonb_typeof(style) = 'object' and pg_column_size(style) < 600),
  read_at              timestamptz,
  deleted_by_sender    boolean not null default false,
  deleted_by_recipient boolean not null default false,
  created_at           timestamptz not null default now(),
  constraint letters_not_self check (sender_id <> recipient_id)
);
create index if not exists letters_recipient_idx on public.letters (recipient_id, kind, created_at desc);
create index if not exists letters_sender_idx on public.letters (sender_id, created_at desc);
alter table public.letters enable row level security;
revoke all on public.letters from anon, authenticated;

-- ---------- 4) OLAYLAR (bildirim tetikleyicisi; icinde kimlik bilgisi YOK) ----------
create table if not exists public.events (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('letter', 'random_letter', 'friend_request', 'friend_accept', 'letter_deleted')),
  ref        uuid[],
  created_at timestamptz not null default now()
);
alter table public.events add column if not exists ref uuid[];
create index if not exists events_user_idx on public.events (user_id, created_at desc);
alter table public.events enable row level security;
revoke all on public.events from anon, authenticated;
grant select on public.events to authenticated;
drop policy if exists "kendi olaylarini gorur" on public.events;
create policy "kendi olaylarini gorur" on public.events
  for select to authenticated using (user_id = auth.uid());

do $$
begin
  alter publication supabase_realtime add table public.events;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

-- ---------- 5) ICERIDEN KULLANILAN YARDIMCILAR (istemci cagiramaz) ----------
create or replace function public._uid()
returns uuid language plpgsql stable security definer set search_path = public as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not_authenticated'; end if;
  return u;
end $$;

create or replace function public._me()
returns uuid language plpgsql stable security definer set search_path = public as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from public.profiles where id = u) then raise exception 'no_profile'; end if;
  return u;
end $$;

create or replace function public._is_friend(a uuid, b uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.friendships f
    where f.user_low = least(a, b) and f.user_high = greatest(a, b) and f.status = 'accepted'
  );
$$;

-- Bir kisinin baskasina nasil gorunecegi: anonimse ve arkadas degilse "Anonim".
create or replace function public._who(p_target uuid, p_viewer uuid, p_force boolean default false)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.profiles;
begin
  select * into p from public.profiles where id = p_target;
  if not found then
    return jsonb_build_object('username', 'Anonim', 'anonymous', true, 'is_friend', false);
  end if;
  if p_force or not p.anonymous or p_target = p_viewer or public._is_friend(p_target, p_viewer) then
    return jsonb_build_object(
      'username', p.username, 'avatar_path', p.avatar_path,
      'instagram', p.instagram, 'tiktok', p.tiktok,
      'anonymous', false, 'is_friend', public._is_friend(p_target, p_viewer));
  end if;
  return jsonb_build_object('username', 'Anonim', 'anonymous', true, 'is_friend', false);
end $$;

create or replace function public._own_json(p public.profiles)
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'username', p.username, 'avatar_path', p.avatar_path,
    'instagram', p.instagram, 'tiktok', p.tiktok,
    'anonymous', p.anonymous, 'notifications', p.notifications,
    'friend_code', p.friend_code);
$$;

create or replace function public._push_event(p_user uuid, p_kind text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.events where user_id = p_user and created_at < now() - interval '2 days';
  insert into public.events (user_id, kind) values (p_user, p_kind);
end $$;

-- Silinen mektup kimlikleriyle birlikte olay (aliciya canli bildirim; push GITMEZ)
create or replace function public._push_event_ref(p_user uuid, p_kind text, p_ref uuid[])
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.events where user_id = p_user and created_at < now() - interval '2 days';
  insert into public.events (user_id, kind, ref) values (p_user, p_kind, p_ref);
end $$;

create or replace function public._check_msg(p_message text, p_style jsonb)
returns void language plpgsql stable as $$
begin
  if p_message is null or char_length(btrim(p_message)) not between 1 and 2000 then
    raise exception 'invalid_message';
  end if;
  if p_style is null or jsonb_typeof(p_style) <> 'object' or pg_column_size(p_style) >= 600 then
    raise exception 'invalid_style';
  end if;
end $$;

create or replace function public._rate_check(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.letters
      where sender_id = p_user and created_at > now() - interval '10 minutes') >= 8 then
    raise exception 'rate_limit';
  end if;
end $$;

-- ---------- 6) PROFIL RPC'LERI ----------
create or replace function public.get_my_profile()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u uuid := public._uid(); p public.profiles;
begin
  select * into p from public.profiles where id = u;
  if not found then return null; end if;
  return public._own_json(p);
end $$;

create or replace function public.claim_profile(p_username text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := public._uid(); p public.profiles;
begin
  if exists (select 1 from public.profiles where id = u) then raise exception 'profile_exists'; end if;
  begin
    insert into public.profiles (id, username) values (u, btrim(coalesce(p_username, '')))
    returning * into p;
  exception
    when unique_violation then raise exception 'username_taken';
    when check_violation then raise exception 'username_invalid';
  end;
  return public._own_json(p);
end $$;

create or replace function public.update_my_profile(
  p_username text, p_avatar_path text, p_instagram text, p_tiktok text,
  p_anonymous boolean, p_notifications boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := public._me(); p public.profiles;
begin
  if p_avatar_path is not null and p_avatar_path <> '' and p_avatar_path not like (u::text || '/%') then
    raise exception 'invalid_avatar';
  end if;
  begin
    update public.profiles set
      username      = btrim(coalesce(p_username, username)),
      avatar_path   = nullif(btrim(coalesce(p_avatar_path, '')), ''),
      instagram     = nullif(ltrim(btrim(coalesce(p_instagram, '')), '@'), ''),
      tiktok        = nullif(ltrim(btrim(coalesce(p_tiktok, '')), '@'), ''),
      anonymous     = coalesce(p_anonymous, anonymous),
      notifications = coalesce(p_notifications, notifications)
    where id = u returning * into p;
  exception
    when unique_violation then raise exception 'username_taken';
    when check_violation then raise exception 'username_invalid';
  end;
  return public._own_json(p);
end $$;

-- Profil linkindeki kodla profil bak (link bilerek paylasildigi icin acik gosterilir).
create or replace function public.lookup_profile_by_code(p_code text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u uuid := public._me(); t public.profiles; f public.friendships; st text;
begin
  select * into t from public.profiles where friend_code = btrim(coalesce(p_code, ''));
  if not found then return null; end if;
  if t.id = u then
    st := 'self';
  else
    select * into f from public.friendships
      where user_low = least(u, t.id) and user_high = greatest(u, t.id);
    if not found then st := 'none';
    elsif f.status = 'accepted' then st := 'friends';
    elsif f.requested_by = u then st := 'pending_out';
    else st := 'pending_in';
    end if;
  end if;
  return jsonb_build_object(
    'username', t.username, 'avatar_path', t.avatar_path,
    'instagram', t.instagram, 'tiktok', t.tiktok, 'state', st);
end $$;

-- ---------- 7) ARKADASLIK RPC'LERI ----------
create or replace function public._request_friend(p_me uuid, p_other uuid, p_via text)
returns text language plpgsql security definer set search_path = public as $$
declare f public.friendships; lo uuid := least(p_me, p_other); hi uuid := greatest(p_me, p_other);
begin
  if p_me = p_other then raise exception 'self'; end if;
  select * into f from public.friendships where user_low = lo and user_high = hi;
  if found then
    if f.status = 'accepted' then return 'already_friends'; end if;
    if f.requested_by = p_me then return 'already_requested'; end if;
    update public.friendships set status = 'accepted' where id = f.id;   -- karsi taraf zaten istek atmisti
    perform public._push_event(p_other, 'friend_accept');
    return 'accepted';
  end if;
  if (select count(*) from public.friendships where requested_by = p_me and status = 'pending') >= 30 then
    raise exception 'too_many_requests';
  end if;
  insert into public.friendships (user_low, user_high, requested_by, via) values (lo, hi, p_me, p_via);
  perform public._push_event(p_other, 'friend_request');
  return 'requested';
end $$;

create or replace function public.friend_request_by_code(p_code text)
returns text language plpgsql security definer set search_path = public as $$
declare u uuid := public._me(); t uuid;
begin
  select id into t from public.profiles where friend_code = btrim(coalesce(p_code, ''));
  if t is null then raise exception 'not_found'; end if;
  return public._request_friend(u, t, 'link');
end $$;

create or replace function public.friend_request_from_letter(p_letter_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare u uuid := public._me(); l public.letters; other uuid;
begin
  select * into l from public.letters
    where id = p_letter_id and (recipient_id = u or sender_id = u);
  if not found then raise exception 'not_found'; end if;
  other := case when l.recipient_id = u then l.sender_id else l.recipient_id end;
  return public._request_friend(u, other, 'letter');
end $$;

create or replace function public.respond_friend_request(p_id uuid, p_accept boolean)
returns boolean language plpgsql security definer set search_path = public as $$
declare u uuid := public._me(); f public.friendships;
begin
  select * into f from public.friendships
    where id = p_id and status = 'pending' and requested_by <> u and u in (user_low, user_high);
  if not found then raise exception 'not_found'; end if;
  if p_accept then
    update public.friendships set status = 'accepted' where id = f.id;
    perform public._push_event(f.requested_by, 'friend_accept');
  else
    delete from public.friendships where id = f.id;
  end if;
  return p_accept;
end $$;

create or replace function public.cancel_friend_request(p_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare u uuid := public._me();
begin
  delete from public.friendships where id = p_id and status = 'pending' and requested_by = u;
  return found;
end $$;

create or replace function public.remove_friend(p_friend_id uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare u uuid := public._me();
begin
  delete from public.friendships
    where user_low = least(u, p_friend_id) and user_high = greatest(u, p_friend_id) and status = 'accepted';
  return found;
end $$;

create or replace function public.my_friends()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u uuid := public._me();
begin
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'friend_id', p.id, 'username', p.username, 'avatar_path', p.avatar_path,
      'instagram', p.instagram, 'tiktok', p.tiktok, 'since', f.created_at)
      order by lower(p.username))
    from public.friendships f
    join public.profiles p on p.id = case when f.user_low = u then f.user_high else f.user_low end
    where f.status = 'accepted' and u in (f.user_low, f.user_high)
  ), '[]'::jsonb);
end $$;

create or replace function public.my_friend_requests()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u uuid := public._me();
begin
  return jsonb_build_object(
    'incoming', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'via', f.via, 'created_at', f.created_at,
        'who', public._who(f.requested_by, u, f.via = 'link')) order by f.created_at desc)
      from public.friendships f
      where f.status = 'pending' and f.requested_by <> u and u in (f.user_low, f.user_high)
    ), '[]'::jsonb),
    'outgoing', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', f.id, 'via', f.via, 'created_at', f.created_at,
        'who', public._who(case when f.user_low = u then f.user_high else f.user_low end, u, f.via = 'link'))
        order by f.created_at desc)
      from public.friendships f
      where f.status = 'pending' and f.requested_by = u
    ), '[]'::jsonb));
end $$;

-- ---------- 8) MEKTUP RPC'LERI ----------
-- p_to = 'friend' (p_friend_id arkadasa) veya 'random' (rastgele biri; kim oldugu DONMEZ).
create or replace function public.send_letter(p_to text, p_friend_id uuid, p_message text, p_style jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := public._me(); target uuid; k text; lid uuid;
begin
  perform public._check_msg(p_message, p_style);
  perform public._rate_check(u);
  if p_to = 'friend' then
    if p_friend_id is null or not public._is_friend(u, p_friend_id) then raise exception 'not_friends'; end if;
    target := p_friend_id; k := 'direct';
  elsif p_to = 'random' then
    if (select count(*) from public.letters
        where sender_id = u and kind = 'random' and reply_to is null
          and created_at > now() - interval '1 day') >= 20 then
      raise exception 'random_limit';
    end if;
    -- once son 7 gunde mektup atmadigin birini sec, yoksa herhangi birini
    select id into target from public.profiles
      where id <> u and id not in (
        select recipient_id from public.letters
        where sender_id = u and kind = 'random' and created_at > now() - interval '7 days')
      order by random() limit 1;
    if target is null then
      select id into target from public.profiles where id <> u order by random() limit 1;
    end if;
    if target is null then raise exception 'no_candidates'; end if;
    k := 'random';
  else
    raise exception 'invalid_target';
  end if;
  insert into public.letters (sender_id, recipient_id, kind, message, style)
    values (u, target, k, btrim(p_message), p_style) returning id into lid;
  perform public._push_event(target, case when k = 'random' then 'random_letter' else 'letter' end);
  return jsonb_build_object('id', lid, 'kind', k);
end $$;

-- Gelen bir mektuba cevap: ayni turde (rastgele/direkt) karsi tarafin gelen kutusuna duser.
create or replace function public.reply_letter(p_letter_id uuid, p_message text, p_style jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := public._me(); l public.letters; lid uuid;
begin
  perform public._check_msg(p_message, p_style);
  perform public._rate_check(u);
  select * into l from public.letters
    where id = p_letter_id and recipient_id = u and not deleted_by_recipient;
  if not found then raise exception 'not_found'; end if;
  if l.kind = 'direct' and not public._is_friend(u, l.sender_id) then raise exception 'not_friends'; end if;
  insert into public.letters (sender_id, recipient_id, kind, reply_to, message, style)
    values (u, l.sender_id, l.kind, l.id, btrim(p_message), p_style) returning id into lid;
  update public.letters set read_at = coalesce(read_at, now()) where id = l.id;
  perform public._push_event(l.sender_id, case when l.kind = 'random' then 'random_letter' else 'letter' end);
  return jsonb_build_object('id', lid, 'kind', l.kind);
end $$;

-- Gelen kutusu. p_kind: 'direct' | 'random' | null (hepsi). Gonderen kimligi _who ile maskelenir.
create or replace function public.inbox(p_kind text default null, p_limit integer default 200)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u uuid := public._me();
begin
  return coalesce((
    select jsonb_agg(x.j order by x.created_at desc) from (
      select l.created_at, jsonb_build_object(
        'id', l.id, 'kind', l.kind, 'message', l.message, 'style', l.style,
        'created_at', l.created_at, 'read_at', l.read_at, 'reply_to', l.reply_to,
        'who', public._who(l.sender_id, u)) as j
      from public.letters l
      where l.recipient_id = u and not l.deleted_by_recipient
        and (p_kind is null or l.kind = p_kind)
      order by l.created_at desc
      limit least(greatest(coalesce(p_limit, 200), 1), 300)
    ) x
  ), '[]'::jsonb);
end $$;

-- Giden kutusu: aliciyi de ayni kurala gore maskeler (anonim alici "Anonim" gorunur).
create or replace function public.outbox(p_limit integer default 200)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u uuid := public._me();
begin
  return coalesce((
    select jsonb_agg(x.j order by x.created_at desc) from (
      select l.created_at, jsonb_build_object(
        'id', l.id, 'kind', l.kind, 'message', l.message, 'style', l.style,
        'created_at', l.created_at, 'read_at', l.read_at,
        'who', public._who(l.recipient_id, u)) as j
      from public.letters l
      where l.sender_id = u and not l.deleted_by_sender
      order by l.created_at desc
      limit least(greatest(coalesce(p_limit, 200), 1), 300)
    ) x
  ), '[]'::jsonb);
end $$;

create or replace function public.mark_read(p_ids uuid[])
returns integer language plpgsql security definer set search_path = public as $$
declare u uuid := public._me(); n integer;
begin
  update public.letters set read_at = now()
    where id = any(p_ids) and recipient_id = u and read_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

-- Gelen kutusundan silme sadece senin kopyani gizler (gonderenin giden kutusunda kalir).
-- Giden kutusundan silme mektubu ALICIDAN DA siler; alici canli olarak haberdar edilir.
create or replace function public.delete_letters(p_ids uuid[], p_box text)
returns integer language plpgsql security definer set search_path = public as $$
declare u uuid := public._me(); n integer; r record;
begin
  if p_box = 'in' then
    update public.letters set deleted_by_recipient = true where id = any(p_ids) and recipient_id = u;
    get diagnostics n = row_count;
    delete from public.letters where id = any(p_ids) and deleted_by_sender and deleted_by_recipient;
  elsif p_box = 'out' then
    for r in
      select recipient_id, array_agg(id) as ids from public.letters
      where id = any(p_ids) and sender_id = u
      group by recipient_id
    loop
      perform public._push_event_ref(r.recipient_id, 'letter_deleted', r.ids);
    end loop;
    delete from public.letters where id = any(p_ids) and sender_id = u;
    get diagnostics n = row_count;
  else
    raise exception 'invalid_box';
  end if;
  return n;
end $$;

create or replace function public.my_counts()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u uuid := public._me();
begin
  return jsonb_build_object(
    'direct', (select count(*) from public.letters
               where recipient_id = u and kind = 'direct' and read_at is null and not deleted_by_recipient),
    'random', (select count(*) from public.letters
               where recipient_id = u and kind = 'random' and read_at is null and not deleted_by_recipient),
    'requests', (select count(*) from public.friendships
                 where status = 'pending' and requested_by <> u and u in (user_low, user_high)));
end $$;

-- "N kisi mektup yazdi" sayaci (giris yapmayanlar da gorur, sadece sayi doner)
create or replace function public.letter_writer_count()
returns integer language sql stable security definer set search_path = public as $$
  select count(distinct sender_id)::int from public.letters;
$$;

-- ---------- 9) PROFIL FOTOGRAFLARI (Storage) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 524288, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = 524288, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "avatar yukle" on storage.objects;
create policy "avatar yukle" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatar guncelle" on storage.objects;
create policy "avatar guncelle" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "avatar sil" on storage.objects;
create policy "avatar sil" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------- 10) FONKSIYON YETKILERI ----------
-- Supabase varsayilani yeni fonksiyonlari anon'a da acar; burada acikca kapatiyoruz.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as sig, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'get_my_profile', 'claim_profile', 'update_my_profile', 'lookup_profile_by_code',
        'friend_request_by_code', 'friend_request_from_letter', 'respond_friend_request',
        'cancel_friend_request', 'remove_friend', 'my_friends', 'my_friend_requests',
        'send_letter', 'reply_letter', 'inbox', 'outbox', 'mark_read', 'delete_letters', 'my_counts')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
    execute format('grant execute on function %s to authenticated', r.sig);
  end loop;

  -- ici fonksiyonlar (_ ile baslar): kimse cagiramaz
  for r in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like '\_%'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.sig);
  end loop;
end $$;

revoke all on function public.letter_writer_count() from public, anon, authenticated;
grant execute on function public.letter_writer_count() to anon, authenticated;


-- ---------- 11) WEB PUSH (site kapaliyken bildirim) ----------
-- Akis: events'e satir eklenir -> tetikleyici (pg_net) 'push' Edge Function'ini cagirir
-- -> fonksiyon kullanicinin abonelik(ler)ine sifreli push yollar. Icerikte kimlik bilgisi YOK.
create extension if not exists pg_net with schema extensions;

create table if not exists public.push_subscriptions (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  endpoint   text not null unique check (char_length(endpoint) <= 800 and endpoint like 'https://%'),
  p256dh     text not null check (char_length(p256dh) <= 200),
  auth       text not null check (char_length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;
grant all on public.push_subscriptions to service_role;
grant usage, select on sequence public.push_subscriptions_id_seq to service_role;

-- Fonksiyon adresi + ortak sir burada tutulur (tools/push-setup.mjs doldurur). Kimse okuyamaz.
create table if not exists public.push_config (
  key   text primary key,
  value text not null
);
alter table public.push_config enable row level security;
revoke all on public.push_config from anon, authenticated;

create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns boolean language plpgsql security definer set search_path = public as $$
declare u uuid := public._me();
begin
  if p_endpoint is null or p_endpoint not like 'https://%' or char_length(p_endpoint) > 800
     or coalesce(char_length(p_p256dh), 0) not between 1 and 200
     or coalesce(char_length(p_auth), 0) not between 1 and 100 then
    raise exception 'invalid_subscription';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
    values (u, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
  -- kullanici basina en fazla 5 cihaz
  delete from public.push_subscriptions
    where user_id = u and id not in (
      select id from public.push_subscriptions where user_id = u order by created_at desc, id desc limit 5);
  return true;
end $$;

create or replace function public.remove_push_subscription(p_endpoint text)
returns boolean language plpgsql security definer set search_path = public as $$
declare u uuid := public._me();
begin
  delete from public.push_subscriptions where user_id = u and endpoint = p_endpoint;
  return found;
end $$;

-- Bildirim kapatilinca tum cihaz kayitlari silinsin
create or replace function public._profile_push_cleanup()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not new.notifications then
    delete from public.push_subscriptions where user_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists profile_push_cleanup_trg on public.profiles;
create trigger profile_push_cleanup_trg after update of notifications on public.profiles
  for each row execute function public._profile_push_cleanup();

-- events INSERT -> Edge Function. Hata olsa bile mektup/istek gonderimi ASLA bozulmaz.
create or replace function public._events_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare url text; sec text;
begin
  if new.kind = 'letter_deleted' then return new; end if;
  if not exists (select 1 from public.profiles where id = new.user_id and notifications)
     or not exists (select 1 from public.push_subscriptions where user_id = new.user_id) then
    return new;
  end if;
  select value into url from public.push_config where key = 'url';
  select value into sec from public.push_config where key = 'secret';
  if url is null or sec is null then return new; end if;
  perform net.http_post(
    url := url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', sec),
    body := jsonb_build_object('user_id', new.user_id, 'kind', new.kind));
  return new;
exception when others then
  return new;
end $$;
drop trigger if exists events_push_trg on public.events;
create trigger events_push_trg after insert on public.events
  for each row execute function public._events_push();

revoke all on function public._profile_push_cleanup() from public, anon, authenticated;
revoke all on function public._events_push() from public, anon, authenticated;
revoke all on function public.save_push_subscription(text, text, text) from public, anon, authenticated;
revoke all on function public.remove_push_subscription(text) from public, anon, authenticated;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.remove_push_subscription(text) to authenticated;


-- ---------- 12) TEST BILDIRIMI ----------
alter table public.events drop constraint if exists events_kind_check;
alter table public.events add constraint events_kind_check
  check (kind in ('letter', 'random_letter', 'friend_request', 'friend_accept', 'test', 'letter_deleted'));

create or replace function public.test_push()
returns boolean language plpgsql security definer set search_path = public as $$
declare u uuid := public._me();
begin
  if exists (select 1 from public.events where user_id = u and kind = 'test' and created_at > now() - interval '30 seconds') then
    raise exception 'rate_limit';
  end if;
  perform public._push_event(u, 'test');
  return true;
end $$;
revoke all on function public.test_push() from public, anon, authenticated;
grant execute on function public.test_push() to authenticated;

-- ---------- 13) CANLI SAYAC ("N kisi mektup yazdi") ----------
-- Yeni bir kisi ilk mektubunu atinca (ya da biri tum mektuplarini silince) herkese acik
-- 'stats' kanalina sadece sayi yayinlanir. Kimlik bilgisi yok.
create or replace function public._letters_count_broadcast()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if exists (select 1 from public.letters where sender_id = new.sender_id and id <> new.id) then return new; end if;
  else
    if exists (select 1 from public.letters where sender_id = old.sender_id) then return old; end if;
  end if;
  perform realtime.send(
    jsonb_build_object('count', (select count(distinct sender_id) from public.letters)),
    'count', 'stats', false);
  return coalesce(new, old);
exception when others then
  return coalesce(new, old);
end $$;
revoke all on function public._letters_count_broadcast() from public, anon, authenticated;
drop trigger if exists letters_count_ins_trg on public.letters;
create trigger letters_count_ins_trg after insert on public.letters
  for each row execute function public._letters_count_broadcast();
drop trigger if exists letters_count_del_trg on public.letters;
create trigger letters_count_del_trg after delete on public.letters
  for each row execute function public._letters_count_broadcast();

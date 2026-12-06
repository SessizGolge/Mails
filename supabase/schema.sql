-- =====================================================================
-- MAILS - Supabase sema (PersonalMails projesi)
-- Supabase Dashboard > SQL Editor > New query > hepsini yapistir > Run
-- Tekrar calistirmak guvenlidir (idempotent).
-- =====================================================================

-- ---------- 1) YAZARLAR ----------
create table if not exists public.authors (
  email      text primary key,
  created_at timestamptz not null default now(),
  constraint authors_email_lowercase check (email = lower(email))
);
alter table public.authors enable row level security;
-- Bilerek hicbir policy yok: tabloya disaridan kimse dogrudan erisemez.
revoke all on public.authors from anon, authenticated;

-- ---------- 2) MEKTUPLAR ----------
create table if not exists public.letters (
  id          uuid primary key default gen_random_uuid(),
  sender_name text not null check (char_length(btrim(sender_name)) between 1 and 40),
  message     text not null check (char_length(btrim(message)) between 1 and 2000),
  style       jsonb not null default '{}'::jsonb
              check (jsonb_typeof(style) = 'object' and pg_column_size(style) < 600),
  created_at  timestamptz not null default now()
);
alter table public.letters enable row level security;

-- ---------- 3) YAZAR MI? (giris yapan kisinin e-postasi authors icinde mi) ----------
create or replace function public.is_author()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.authors a
    where a.email = lower(coalesce(auth.jwt() ->> 'email', ''))
      -- sadece Google ile girilmis oturumlar (e-posta/sifre ile acilan hesaplar yazar sayilmaz)
      and coalesce(auth.jwt() -> 'app_metadata' ->> 'provider', '') = 'google'
  );
$$;
revoke all on function public.is_author() from public;
grant execute on function public.is_author() to anon, authenticated;

-- ---------- 4) "N kisi mektup yazdi" sayaci (herkese acik, sadece sayi doner) ----------
create or replace function public.letter_writer_count()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select count(distinct lower(btrim(sender_name)))::int from public.letters;
$$;
revoke all on function public.letter_writer_count() from public;
grant execute on function public.letter_writer_count() to anon, authenticated;

-- ---------- 5) YETKILER (RLS) ----------
revoke all on public.letters from anon, authenticated;
-- Sadece 3 sutuna yazilabilir: id / created_at istemciden degistirilemez.
grant insert (sender_name, message, style) on public.letters to anon, authenticated;
grant select on public.letters to authenticated;
-- Silme sadece giris yapmis kullanicilara acik; asil kontrol asagidaki policy (sadece yazarlar).
grant delete on public.letters to authenticated;

drop policy if exists "herkes mektup yazabilir" on public.letters;
create policy "herkes mektup yazabilir"
  on public.letters for insert
  to anon, authenticated
  with check (true);

drop policy if exists "sadece yazarlar okuyabilir" on public.letters;
create policy "sadece yazarlar okuyabilir"
  on public.letters for select
  to authenticated
  using (public.is_author());

drop policy if exists "sadece yazarlar silebilir" on public.letters;
create policy "sadece yazarlar silebilir"
  on public.letters for delete
  to authenticated
  using (public.is_author());

-- ---------- 5b) SPAM KORUMASI (sunucu tarafi; istemci beklemesi kolayca asilir) ----------
-- IP basina 10 dakikada en fazla 8 mektup. IP'nin kendisi saklanmaz, sadece hash'i.
create table if not exists public.letter_rate (
  ip_hash    text not null,
  created_at timestamptz not null default now()
);
create index if not exists letter_rate_idx on public.letter_rate (ip_hash, created_at);
alter table public.letter_rate enable row level security;
revoke all on public.letter_rate from anon, authenticated;

create or replace function public.letters_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  hdrs json;
  ip   text := '';
  h    text;
  n    integer;
begin
  begin
    hdrs := current_setting('request.headers', true)::json;
    ip   := btrim(split_part(coalesce(hdrs ->> 'x-forwarded-for', ''), ',', 1));
  exception when others then
    ip := '';
  end;
  h := md5('mails:' || ip);

  delete from public.letter_rate where created_at < now() - interval '1 day';
  select count(*) into n from public.letter_rate
    where ip_hash = h and created_at > now() - interval '10 minutes';
  if n >= 8 then
    raise exception 'rate_limit' using errcode = 'P0001';
  end if;
  insert into public.letter_rate (ip_hash) values (h);

  new.id := gen_random_uuid();
  new.created_at := now();
  return new;
end $$;
revoke all on function public.letters_guard() from public;

drop trigger if exists letters_guard_trg on public.letters;
create trigger letters_guard_trg
  before insert on public.letters
  for each row execute function public.letters_guard();

-- ---------- 6) CANLI BILDIRIM (yeni mektup aninda yazarin ekranina duser) ----------
do $$
begin
  alter publication supabase_realtime add table public.letters;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

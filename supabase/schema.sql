create table if not exists public.tasks (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 500),
  bucket text not null check (bucket in ('today','week','backlog')),
  done boolean not null default false,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.tasks add column if not exists due date;
update public.tasks
  set due = (created_at at time zone 'Europe/Warsaw')::date + case bucket when 'week' then 6 else 0 end
  where due is null and bucket <> 'backlog';
alter table public.tasks add column if not exists repeat_every text;
alter table public.tasks drop constraint if exists tasks_repeat_every_check;
alter table public.tasks add constraint tasks_repeat_every_check
  check (repeat_every in ('day','2days','week','month') or repeat_every ~ '^d[1-9][0-9]{0,2}$');
alter table public.tasks enable row level security;
drop policy if exists "own tasks" on public.tasks;
create policy "own tasks" on public.tasks for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.tasks to authenticated;

-- starsza zmiana (np. z telefonu, który był offline) nie nadpisuje nowszej
create or replace function public.keep_newest() returns trigger language plpgsql as $$
begin
  if new.updated_at < old.updated_at then return null; end if;
  return new;
end $$;
drop trigger if exists tasks_keep_newest on public.tasks;
create trigger tasks_keep_newest before update on public.tasks
  for each row execute function public.keep_newest();

-- Magazyn
create table if not exists public.stock (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  category text not null check (category in ('chemia','food','other')),
  unit text not null default 'szt.',
  qty numeric not null check (qty >= 0),
  target numeric not null check (target >= 0),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.stock add column if not exists promo_url text;
alter table public.stock add column if not exists promo_price numeric;
alter table public.stock add column if not exists promo_until date;
alter table public.stock add column if not exists warehouse smallint;
alter table public.stock drop constraint if exists stock_warehouse_check;
alter table public.stock add constraint stock_warehouse_check check (warehouse between 1 and 4);
alter table public.stock enable row level security;
drop policy if exists "own stock" on public.stock;
create policy "own stock" on public.stock for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.stock to authenticated;
drop trigger if exists stock_keep_newest on public.stock;
create trigger stock_keep_newest before update on public.stock
  for each row execute function public.keep_newest();

-- Postanowienia
create table if not exists public.resolutions (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  category text not null check (category in ('finance','health','growth','daily')),
  frequency text not null check (frequency in ('week','month','quarter','year')),
  date_from date not null,
  date_to date not null check (date_to >= date_from),
  checks jsonb not null default '[]',
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.resolutions add column if not exists check_day smallint check (check_day between 1 and 7);
alter table public.resolutions add column if not exists goal_count integer check (goal_count between 1 and 100000);
alter table public.resolutions add column if not exists progress jsonb not null default '[]';
alter table public.resolutions add column if not exists source text check (source in ('simkl_series','simkl_all'));
alter table public.resolutions enable row level security;
drop policy if exists "own resolutions" on public.resolutions;
create policy "own resolutions" on public.resolutions for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.resolutions to authenticated;
drop trigger if exists resolutions_keep_newest on public.resolutions;
create trigger resolutions_keep_newest before update on public.resolutions
  for each row execute function public.keep_newest();

-- Budżet
create table if not exists public.budget_categories (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('income','expense')),
  group_name text not null check (char_length(group_name) between 1 and 100),
  name text not null check (char_length(name) between 1 and 200),
  position integer not null default 0,
  plan jsonb not null default '{}',
  due_day smallint check (due_day between 1 and 31),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.budget_entries (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category_id uuid not null,
  amount numeric(12,2) not null,
  date date not null,
  note text not null default '' check (char_length(note) <= 300),
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.budget_categories enable row level security;
alter table public.budget_entries enable row level security;
drop policy if exists "own budget categories" on public.budget_categories;
create policy "own budget categories" on public.budget_categories for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "own budget entries" on public.budget_entries;
create policy "own budget entries" on public.budget_entries for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.budget_categories, public.budget_entries to authenticated;
drop trigger if exists budget_categories_keep_newest on public.budget_categories;
create trigger budget_categories_keep_newest before update on public.budget_categories
  for each row execute function public.keep_newest();
drop trigger if exists budget_entries_keep_newest on public.budget_entries;
create trigger budget_entries_keep_newest before update on public.budget_entries
  for each row execute function public.keep_newest();

-- Paragony
alter table public.budget_entries add column if not exists receipt text;
alter table public.budget_entries add column if not exists items jsonb;
create table if not exists public.budget_products (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  category_id uuid not null,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.budget_products enable row level security;
drop policy if exists "own budget products" on public.budget_products;
create policy "own budget products" on public.budget_products for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.budget_products to authenticated;
drop trigger if exists budget_products_keep_newest on public.budget_products;
create trigger budget_products_keep_newest before update on public.budget_products
  for each row execute function public.keep_newest();

-- Kupony
create table if not exists public.coupons (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  shop text,
  code text,
  valid_until date,
  link text,
  note text,
  used boolean not null default false,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.coupons enable row level security;
drop policy if exists "own coupons" on public.coupons;
create policy "own coupons" on public.coupons for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.coupons to authenticated;
drop trigger if exists coupons_keep_newest on public.coupons;
create trigger coupons_keep_newest before update on public.coupons
  for each row execute function public.keep_newest();

-- Wydatki specjalne
create table if not exists public.specials (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  amount numeric not null check (amount > 0),
  saved numeric not null default 0 check (saved >= 0),
  due date not null,
  repeat_every text check (repeat_every in ('quarter','year')),
  done boolean not null default false,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.specials enable row level security;
drop policy if exists "own specials" on public.specials;
create policy "own specials" on public.specials for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.specials to authenticated;
drop trigger if exists specials_keep_newest on public.specials;
create trigger specials_keep_newest before update on public.specials
  for each row execute function public.keep_newest();

-- Pulpit: jeden wiersz na dzień i jeden z celami
create table if not exists public.fitness (
  id text not null check (id = 'goals' or id ~ '^\d{4}-\d{2}-\d{2}$'),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  steps integer check (steps >= 0),
  kcal numeric check (kcal >= 0),
  kcal_fitatu numeric check (kcal_fitatu >= 0),
  activities jsonb not null default '[]',
  goals jsonb,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.fitness enable row level security;
drop policy if exists "own fitness" on public.fitness;
create policy "own fitness" on public.fitness for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.fitness to authenticated;
drop trigger if exists fitness_keep_newest on public.fitness;
create trigger fitness_keep_newest before update on public.fitness
  for each row execute function public.keep_newest();

-- Lista zakupów
create table if not exists public.shopping (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  category text not null default 'other',
  shop text,
  qty numeric not null default 1 check (qty > 0),
  unit text not null default 'szt.',
  done boolean not null default false,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.shopping enable row level security;
drop policy if exists "own shopping" on public.shopping;
create policy "own shopping" on public.shopping for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.shopping to authenticated;
drop trigger if exists shopping_keep_newest on public.shopping;
create trigger shopping_keep_newest before update on public.shopping
  for each row execute function public.keep_newest();

-- Magazyn: oznaczenie, że produkt jest już zamówiony
alter table public.stock add column if not exists ordered boolean not null default false;

-- Postanowienia: lista pozycji do odhaczenia
alter table public.resolutions add column if not exists items jsonb;

-- Powiadomienia o 9:00. Obie tabele widzi tylko funkcja „push” (klucz serwerowy).
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create table if not exists public.push_config (
  id integer primary key check (id = 1),
  public_key text not null,
  private_jwk jsonb not null,
  last_sent date
);
alter table public.push_subscriptions enable row level security;
alter table public.push_config enable row level security;
revoke all on public.push_subscriptions, public.push_config from anon, authenticated;
grant select, insert, update, delete on public.push_subscriptions, public.push_config to service_role;
grant select on public.tasks, public.budget_categories, public.budget_entries, public.specials, public.coupons, public.resolutions to service_role;

-- harmonogram: 7:00 i 8:00 UTC, funkcja wysyła tylko wtedy, gdy w Polsce jest 9:00 (czas letni i zimowy)
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('wsz-powiadomienia', '0 7,8 * * *', $job$
  select net.http_post(
    url := 'https://rnvofboodsdvbtihhtxl.supabase.co/functions/v1/push',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{"action":"daily"}'::jsonb
  );
$job$);

-- Zdrowie: leki, wizyty i pomiary
create table if not exists public.health (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('med','visit','measure')),
  title text not null check (char_length(title) between 1 and 200),
  note text,
  date date,
  at_time text,
  value numeric,
  value2 numeric,
  unit text,
  log jsonb not null default '[]',
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.health enable row level security;
drop policy if exists "own health" on public.health;
create policy "own health" on public.health for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.health to authenticated;
grant select on public.health to service_role;
drop trigger if exists health_keep_newest on public.health;
create trigger health_keep_newest before update on public.health
  for each row execute function public.keep_newest();

-- Ręczna kolejność na listach
create table if not exists public.list_order (
  id text not null,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  ids jsonb not null default '[]',
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
alter table public.list_order enable row level security;
drop policy if exists "own list_order" on public.list_order;
create policy "own list_order" on public.list_order for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.list_order to authenticated;
drop trigger if exists list_order_keep_newest on public.list_order;
create trigger list_order_keep_newest before update on public.list_order
  for each row execute function public.keep_newest();

-- Ważne daty
create table if not exists public.important_dates (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  kind text not null default 'other',
  date date not null,
  yearly boolean not null default true,
  note text,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.important_dates enable row level security;
drop policy if exists "own important_dates" on public.important_dates;
create policy "own important_dates" on public.important_dates for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.important_dates to authenticated;
drop trigger if exists important_dates_keep_newest on public.important_dates;
create trigger important_dates_keep_newest before update on public.important_dates
  for each row execute function public.keep_newest();

-- Większe zakupy
create table if not exists public.big_purchases (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  price numeric,
  priority smallint not null default 2,
  link text,
  note text,
  planned boolean not null default false,
  bought boolean not null default false,
  bought_at date,
  bought_price numeric,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.big_purchases enable row level security;
drop policy if exists "own big_purchases" on public.big_purchases;
create policy "own big_purchases" on public.big_purchases for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
grant select, insert, update on public.big_purchases to authenticated;
drop trigger if exists big_purchases_keep_newest on public.big_purchases;
create trigger big_purchases_keep_newest before update on public.big_purchases
  for each row execute function public.keep_newest();

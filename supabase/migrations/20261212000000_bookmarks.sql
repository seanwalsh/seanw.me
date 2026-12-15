-- Bookmarks saved from the Chrome extension (or by hand), organised into groups.
-- Writes from the extension go through /api/bookmarks with the secret key; the
-- dashboard reads and writes as the signed-in admin under RLS.

create table public.bookmark_groups (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 100),
  position   integer not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table public.bookmarks (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  url         text not null check (url ~* '^https?://'),
  title       text,
  note        text,
  tags        text[] not null default '{}',
  favicon     text,
  is_favorite boolean not null default false,
  position    integer not null default 0,
  group_id    uuid references public.bookmark_groups (id) on delete set null,  -- null = ungrouped
  link_id     uuid references public.links (id) on delete set null,            -- optional short link
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, url)
);

create index bookmarks_user_group_idx on public.bookmarks (user_id, group_id, position);
create index bookmarks_tags_idx on public.bookmarks using gin (tags);
create index bookmark_groups_user_idx on public.bookmark_groups (user_id, position);

create trigger bookmarks_touch_updated_at
  before update on public.bookmarks
  for each row execute function public.touch_updated_at();

alter table public.bookmark_groups enable row level security;
alter table public.bookmarks enable row level security;

create policy "owner manages bookmark groups" on public.bookmark_groups
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "owner manages bookmarks" on public.bookmarks
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

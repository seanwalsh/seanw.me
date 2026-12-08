-- Document management: files (images to start), collections, and trash.
-- The bytes live in S3 under files/<sha256>/; only metadata is stored here.

create table public.files (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  hash              text not null check (hash ~ '^[0-9a-f]{64}$'),
  original_filename text not null,
  title             text not null,
  mime_type         text not null,
  size_bytes        bigint not null check (size_bytes > 0),
  width             integer,
  height            integer,
  taken_at          timestamptz,
  metadata          jsonb not null default '{}',
  tags              text[] not null default '{}',
  trashed_at        timestamptz,          -- null = in the library
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (user_id, hash)
);

create index files_user_created_idx on public.files (user_id, created_at desc);
create index files_tags_idx on public.files using gin (tags);

create trigger files_touch_updated_at
  before update on public.files
  for each row execute function public.touch_updated_at();

create table public.collections (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table public.collection_files (
  collection_id uuid not null references public.collections (id) on delete cascade,
  file_id       uuid not null references public.files (id) on delete cascade,
  added_at      timestamptz not null default now(),
  primary key (collection_id, file_id)
);

create index collection_files_file_idx on public.collection_files (file_id);

alter table public.files enable row level security;
alter table public.collections enable row level security;
alter table public.collection_files enable row level security;

create policy "owner manages files" on public.files
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "owner manages collections" on public.collections
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Both ends of a membership must belong to the caller.
create policy "owner manages collection files" on public.collection_files
  for all to authenticated
  using (exists (select 1 from public.collections c where c.id = collection_id and c.user_id = (select auth.uid())))
  with check (
    exists (select 1 from public.collections c where c.id = collection_id and c.user_id = (select auth.uid()))
    and exists (select 1 from public.files f where f.id = file_id and f.user_id = (select auth.uid()))
  );

-- Every tag in use on files that aren't in the trash.
create function public.file_tags()
returns setof text
language sql stable security invoker set search_path = '' as $$
  select distinct t from public.files f, unnest(f.tags) t where f.trashed_at is null order by t;
$$;

-- Add tags to several files at once, keeping the ones they already have.
create function public.add_file_tags(p_ids uuid[], p_tags text[])
returns void
language sql security invoker set search_path = '' as $$
  update public.files
     set tags = array(select distinct t from unnest(tags || p_tags) t order by t)
   where id = any (p_ids);
$$;

revoke execute on function public.file_tags() from public, anon;
revoke execute on function public.add_file_tags(uuid[], text[]) from public, anon;
grant execute on function public.file_tags() to authenticated;
grant execute on function public.add_file_tags(uuid[], text[]) to authenticated;

-- Collections with the number of files in each, not counting the trash.
create function public.collection_summaries()
returns table (id uuid, name text, file_count bigint)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.name, count(f.id)
    from public.collections c
    left join public.collection_files cf on cf.collection_id = c.id
    left join public.files f on f.id = cf.file_id and f.trashed_at is null
   group by c.id, c.name
   order by c.name;
$$;

revoke execute on function public.collection_summaries() from public, anon;
grant execute on function public.collection_summaries() to authenticated;

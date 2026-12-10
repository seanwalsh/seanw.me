-- Files can be marked hidden; the app shows or hides them with one setting.
alter table public.files add column hidden boolean not null default false;

-- The tag and collection lists must not give hidden files away when they are hidden.
-- The new argument defaults to "everything", so callers that don't pass it behave as before.
drop function public.file_tags();
create function public.file_tags(p_include_hidden boolean default true)
returns setof text
language sql stable security invoker set search_path = '' as $$
  select distinct t from public.files f, unnest(f.tags) t
   where f.trashed_at is null and (p_include_hidden or not f.hidden)
   order by t;
$$;

drop function public.collection_summaries();
create function public.collection_summaries(p_include_hidden boolean default true)
returns table (id uuid, name text, file_count bigint)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.name, count(f.id)
    from public.collections c
    left join public.collection_files cf on cf.collection_id = c.id
    left join public.files f on f.id = cf.file_id and f.trashed_at is null and (p_include_hidden or not f.hidden)
   group by c.id, c.name
   order by c.name;
$$;

revoke execute on function public.file_tags(boolean) from public, anon;
revoke execute on function public.collection_summaries(boolean) from public, anon;
grant execute on function public.file_tags(boolean) to authenticated;
grant execute on function public.collection_summaries(boolean) to authenticated;

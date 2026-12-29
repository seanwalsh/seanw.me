-- A duplicate upload (same bytes, different name) used to drop its name, so searching for that name
-- found nothing. Every other name a file has been uploaded under is now kept.
alter table public.files add column other_filenames text[] not null default '{}';

-- All of a file's names, one per line. PostgREST exposes a function that takes the row as a computed
-- column, so the library search can filter `filenames.ilike...` like any other column.
create function public.filenames(f public.files)
returns text
language sql stable security invoker set search_path = '' as $$
  select f.original_filename || coalesce(E'\n' || nullif(array_to_string(f.other_filenames, E'\n'), ''), '');
$$;

revoke execute on function public.filenames(public.files) from public, anon;
grant execute on function public.filenames(public.files) to authenticated;

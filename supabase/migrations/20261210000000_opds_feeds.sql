-- A collection can be an OPDS feed that e-reader apps read through a secret URL.
alter table public.collections
  add column kind text not null default 'collection' check (kind in ('collection', 'opds')),
  add column feed_token text unique,
  add constraint collections_feed_token_matches_kind check ((kind = 'opds') = (feed_token is not null));

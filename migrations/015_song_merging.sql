-- Song merging and album editions.
--
-- One song counts once whichever release it was played from, and has exactly
-- one home album. Everything derived here comes from `rebuild_songs()`, which
-- both the hourly job and the site call, so the rules live in one place.
--
-- Additive: new tables, new nullable columns, new functions. `plays` is never
-- touched. The site and hourly job from before this migration keep working.
-- Safe to re-run. (013 and 014 were used by the reverted Deezer work.)
--
-- Run once per branch, then:  select rebuild_songs();

begin;
set search_path = public;

-- ---------------------------------------------------------------------------
-- Tables and columns
-- ---------------------------------------------------------------------------

alter table tracks
  add column if not exists song_key text;              -- derived: uri of the song's anchor track
create index if not exists tracks_song_key_idx on tracks (song_key);

alter table albums
  add column if not exists album_type           text,  -- Spotify: album | single | compilation
  add column if not exists tracklist_fetched_at timestamptz,
  add column if not exists canonical_id         text,  -- derived: the copy that stands for this album
  add column if not exists family_key           text;  -- derived: id of the base edition
create index if not exists albums_canonical_id_idx on albums (canonical_id);
create index if not exists albums_family_key_idx   on albums (family_key);

-- derived, one row per song
create table if not exists songs (
  song_key          text primary key,
  name              text not null,
  primary_artist_id text references artists(id),
  home_album_id     text references albums(id)
);
create index if not exists songs_home_album_id_idx on songs (home_album_id);

-- derived, the pairs waiting for a manual decision
create table if not exists song_reviews (
  song_key    text primary key,
  against_key text not null,
  reason      text not null
                check (reason in ('length', 'no length', 'same album', 'generic title', 'guest credit'))
);

-- Manual song decisions. Another track = "belongs with that song", itself =
-- "keep separate", no row = automatic. No foreign keys on purpose: deleting
-- and re-resolving a track must not lose a decision.
create table if not exists song_overrides (
  track_uri  text primary key,
  anchor_uri text not null,
  decided_at timestamptz not null default now()
);

-- Manual album decisions. Same idea, for two separate questions:
--   family_album_id  which album this is an edition of (itself = none)
--   copy_of          which album this is just another copy of (itself = not a copy)
create table if not exists edition_overrides (
  album_id        text primary key,
  family_album_id text,
  is_base         boolean not null default false,
  copy_of         text,
  decided_at      timestamptz not null default now()
);

create or replace function song_overrides_no_cycle() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  cur  text := new.anchor_uri;
  nxt  text;
  hops int := 0;
begin
  while cur <> new.track_uri loop
    select anchor_uri into nxt from song_overrides where track_uri = cur;
    exit when nxt is null or nxt = cur;
    cur := nxt;
    hops := hops + 1;
    if hops > 100 then raise exception 'song override chain is too long'; end if;
    if cur = new.track_uri then
      raise exception 'song override for % would loop back to itself', new.track_uri;
    end if;
  end loop;
  return new;
end $$;

drop trigger if exists song_overrides_no_cycle on song_overrides;
create trigger song_overrides_no_cycle before insert or update on song_overrides
  for each row execute function song_overrides_no_cycle();

create or replace function edition_overrides_no_cycle() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare
  cur  text;
  nxt  text;
  hops int;
  col  text;
begin
  foreach col in array array['family_album_id', 'copy_of'] loop
    cur := to_jsonb(new) ->> col;
    hops := 0;
    while cur is not null and cur <> new.album_id loop
      execute format('select %I from edition_overrides where album_id = $1', col) into nxt using cur;
      exit when nxt is null or nxt = cur;
      cur := nxt;
      hops := hops + 1;
      if hops > 100 then raise exception 'edition override chain is too long'; end if;
      if cur = new.album_id then
        raise exception 'edition override for % would loop back to itself', new.album_id;
      end if;
    end loop;
  end loop;
  return new;
end $$;

drop trigger if exists edition_overrides_no_cycle on edition_overrides;
create trigger edition_overrides_no_cycle before insert or update on edition_overrides
  for each row execute function edition_overrides_no_cycle();

-- ---------------------------------------------------------------------------
-- Wording rules
-- ---------------------------------------------------------------------------

-- Case, spacing, and curly/straight punctuation.
create or replace function song_tidy(s text) returns text
language sql immutable parallel safe as $$
  select btrim(regexp_replace(
    translate(lower(normalize(coalesce(s, ''), NFC)),
      U&'\2018\2019\02BC\2032\0060\201C\201D\2033\2010\2011\2012\2013\2014\2015\2212\00A0',
      '''''''''''"""------- '),
    '\s+', ' ', 'g'))
$$;

-- The title two versions are compared by: remaster and guest tags removed,
-- everything else ("- Live", "(Remix)", "(Taylor's Version)") kept.
create or replace function song_title(s text) returns text
language plpgsql immutable parallel safe set search_path = public, pg_temp as $$
declare
  remaster constant text := '(?:\d{4} )?remaster(?:ed)?(?: version)?(?: \d{4})?';
  guest    constant text := '(?:feat\.?|ft\.?|featuring|with) ';
  t   text := song_tidy(s);
  res text;
begin
  if t !~ '[(\[]|remaster' then return t; end if;  -- most titles: nothing to remove
  res := regexp_replace(t,   '\s*[(\[]' || remaster || '[)\]]', '', 'g');
  res := regexp_replace(res, '\s+- ' || remaster || '(?=$| - )', '', 'g');
  res := regexp_replace(res, '\s*\(' || guest || '[^()]*(?:\([^()]*\)[^()]*)*\)', '', 'g');
  res := regexp_replace(res, '\s*\[' || guest || '[^\[\]]*\]', '', 'g');
  res := btrim(regexp_replace(res, '\s+', ' ', 'g'));
  return case when res = '' then t else res end;
end $$;

-- Who the title credits as a guest, sorted, however the credit is written:
-- "(feat. A & B)" and "[with B, A]" are the same credit.
create or replace function song_guests(s text) returns text
language sql immutable parallel safe set search_path = public, pg_temp as $$
  select case when s !~ '[(\[]' then '' else (
  select coalesce(string_agg(distinct g, ', ' order by g), '')
  from (
    select btrim(g) as g
    from regexp_matches(song_tidy(s),
           '[(\[](?:feat\.?|ft\.?|featuring|with) ([^()\[\]]*)', 'g') m,
         regexp_split_to_table(m[1],
           ',| & | and | \+ |(?:^|\s)(?:feat\.?|ft\.?|featuring|with)\s') g
  ) x
  where g <> '') end
$$;

create or replace function song_title_is_generic(title text) returns boolean
language sql immutable parallel safe as $$
  select title in ('intro', 'outro', 'interlude', 'skit', 'prelude', 'untitled')
$$;

-- Album name with edition wording removed. Wording that marks a new recording
-- or a different work (live, remixes, Taylor's Version) is never removed.
create or replace function album_base_name(s text) returns text
language plpgsql immutable parallel safe set search_path = public, pg_temp as $$
declare
  edition  constant text :=
    'deluxe|directors?''?s? cut|expanded|anniversary|\yedition\y|\ybonus\y|remaster|collector|reissue'
    '|^explicit(?: version)?$|^(?:standard|international|u\.s\.|standard us) version$';
  new_work constant text :=
    '\ylive\y|remix|taylor''s|acoustic|instrumental|karaoke|\ydemos?\y|session|unplugged'
    '|commentary|slowed|sped up|chopped|\ycover\y';
  cur text := song_tidy(s);
  m   text[];
begin
  loop
    m := regexp_match(cur, '^(.+)[(\[]([^()\[\]]*)[)\]]$');
    if m is null then m := regexp_match(cur, '^(.+)(?: - |: |, | / )([^:,]+)$'); end if;
    if m is null then
      m := regexp_match(cur, '^(.+?) ((?:\d+(?:st|nd|rd|th) anniversary |super |anniversary |special |expanded |deluxe |remastered )+edition)$');
    end if;
    exit when m is null or btrim(m[1]) = '' or m[2] !~ edition or m[2] ~ new_work;
    cur := btrim(m[1]);
  end loop;
  return cur;
end $$;

-- Name used to spot copies of one album: punctuation ignored, except "+",
-- which artists use to mark an extended edition.
create or replace function album_copy_name(s text) returns text
language sql immutable parallel safe set search_path = public, pg_temp as $$
  select coalesce(nullif(regexp_replace(song_tidy(s), '[^[:alnum:]+]+', '', 'g'), ''), song_tidy(s))
$$;

-- ---------------------------------------------------------------------------
-- The grouping
-- ---------------------------------------------------------------------------

create or replace function rebuild_songs() returns jsonb
language plpgsql set search_path = public, pg_temp set client_min_messages = warning as $$
declare
  -- Two versions merge by themselves only when their lengths are this close.
  length_tolerance_ms constant int := 2000;
  -- Two same-named albums are copies when track count and tracks agree this much.
  copy_similarity constant numeric := 0.8;

  x   record;
  hit record;
begin
  perform pg_advisory_xact_lock(hashtext('rebuild_songs'));
  drop table if exists _t, _a, _known, _bucket, _rev, _home;

  -- ---- working copies ------------------------------------------------------

  create temporary table _t on commit drop as
  select t.uri, t.album_id, t.disc_number as disc, t.track_number as pos,
         nullif(t.duration_ms, 0) as ms,
         n.name, w.title, song_guests(n.name) as guests,
         ta.artist_id,
         case when ta.artist_id is null or n.name = '' then 'uri:' || t.uri
              else ta.artist_id || '|' || w.title end as bucket,
         coalesce(al.release_date, date '9999-12-31') as released,
         al.id as canonical_id,
         (o.anchor_uri = t.uri) is true as pinned,
         case when o.anchor_uri <> t.uri then o.anchor_uri end as target,
         o.anchor_uri is not null and o.anchor_uri <> t.uri as decided,
         (o.anchor_uri = t.uri) is true as settled,  -- kept separate by hand: no need to ask again
         case when o.anchor_uri = t.uri then t.uri end as song_key
  from tracks t
  left join albums al on al.id = t.album_id
  left join lateral (
    select ta.artist_id from track_artists ta
    where ta.track_uri = t.uri and ta.role = 'primary'
    order by ta.artist_id limit 1) ta on true
  left join lateral (
    select so.anchor_uri from song_overrides so
    where so.track_uri = t.uri
      and exists (select 1 from tracks a where a.uri = so.anchor_uri)) o on true
  cross join lateral (
    -- Spotify returns removed tracks with a blank name; the play kept the real one
    select coalesce(nullif(btrim(t.name), ''),
                    (select p.track_name from plays p where p.track_uri = t.uri order by p.id limit 1),
                    '') as name) n
  cross join lateral (select song_title(n.name) as title offset 0) w;  -- offset 0: work it out once
  create unique index on _t (uri);
  create index on _t (bucket);
  create index on _t (album_id);
  create index on _t (target);
  create index on _t (song_key);  -- must exist before the updates below to be usable in this transaction

  create temporary table _a on commit drop as
  select al.id, al.name, al.primary_artist_id as artist_id,
         coalesce(al.total_tracks, 0) as total,
         coalesce(al.release_date, date '9999-12-31') as released,
         -- where the type isn't stored yet: releases of up to 6 tracks are
         -- nearly always singles/EPs, longer ones albums
         coalesce(al.album_type, case when al.total_tracks <= 6 then 'single' else 'album' end) as type,
         exists (select 1 from album_ratings r where r.album_id = al.id) as rated,
         0::bigint as plays,
         coalesce(al.primary_artist_id, al.id) || '|' || album_copy_name(al.name) as copy_group,
         case when eo.copy_of = al.id then al.id end as canonical_id,
         case when eo.copy_of <> al.id then eo.copy_of end as copy_target,
         eo.copy_of is not null as copy_decided,
         null::text as fam, null::text as fam_target,
         false as base_decided, null::timestamptz as base_at,
         al.release_date as first_released
  from albums al
  left join lateral (
    select o.copy_of from edition_overrides o
    where o.album_id = al.id and exists (select 1 from albums tgt where tgt.id = o.copy_of)) eo on true;
  create unique index on _a (id);
  create index on _a (copy_group);

  update _a set plays = c.plays
  from (select t.album_id, count(*) as plays
        from plays p join _t t on t.uri = p.track_uri
        where p.source = 'live' or p.ms_played >= 30000
        group by 1) c
  where c.album_id = _a.id;

  create temporary table _known on commit drop as
  select distinct album_id, title from _t where album_id is not null;
  create index on _known (album_id);

  analyze _t; analyze _a; analyze _known;

  -- ---- 1. copies of the same album ------------------------------------------
  -- Same artist, same name, nearly the same tracks. The rated copy stands for
  -- the album, otherwise the latest release (a later copy is usually an edit).

  update _a set canonical_id = id
  where not copy_decided
    and copy_group in (select copy_group from _a where not copy_decided group by 1 having count(*) = 1);

  for x in
    select id, copy_group, total, released from _a
    where not copy_decided and canonical_id is null
    order by copy_group, rated desc, released desc, total desc, plays desc, id
  loop
    select h.id into hit
    from _a h
    cross join lateral (
      select (select count(*) from _known k where k.album_id = h.id) as h_known,
             (select count(*) from _known k where k.album_id = x.id) as x_known,
             (select count(*) from _known k join _known j on j.title = k.title
              where k.album_id = h.id and j.album_id = x.id) as shared) s
    where h.copy_group = x.copy_group and h.canonical_id = h.id and not h.copy_decided
      and least(h.total, x.total) >= copy_similarity * greatest(h.total, x.total)
      and case
            -- against a full tracklist: too many tracks that aren't on it
            when s.h_known >= h.total
              and s.x_known - s.shared > (1 - copy_similarity) * greatest(h.total, x.total) then false
            when s.x_known >= x.total
              and s.h_known - s.shared > (1 - copy_similarity) * greatest(h.total, x.total) then false
            -- nothing speaks against it: a known shared song or a close release date is enough
            else s.shared > 0 or (x.total > 1 and abs(h.released - x.released) <= 366)
          end
    order by h.rated desc, h.released desc, h.total desc, h.plays desc, h.id
    limit 1;
    update _a set canonical_id = coalesce(hit.id, x.id) where id = x.id;
  end loop;

  loop
    update _a a set canonical_id = o.canonical_id
    from _a o where o.id = a.copy_target and a.canonical_id is null and o.canonical_id is not null;
    exit when not found;
  end loop;
  update _a set canonical_id = id where canonical_id is null;

  update _a c set first_released = g.d
  from (select canonical_id, min(released) as d from _a group by 1) g
  where g.canonical_id = c.id;

  update _t set canonical_id = a.canonical_id from _a a where a.id = _t.album_id;

  -- ---- 2. songs --------------------------------------------------------------

  create temporary table _rev (song_key text, against text, reason text) on commit drop;

  loop  -- versions told to stay with a song that is kept separate
    update _t a set settled = true from _t o where o.uri = a.target and o.settled and not a.settled;
    exit when not found;
  end loop;

  create temporary table _bucket on commit drop as
  select t.bucket from _t t group by 1
  having count(*) > 1 and bool_or(not pinned and not decided);

  update _t set song_key = uri
  where song_key is null and not decided and _t.bucket not in (select k.bucket from _bucket k);

  for x in
    select t.* from _t t join _bucket k on k.bucket = t.bucket
    where not t.pinned and not t.decided
    order by t.bucket, t.released, t.uri
  loop
    -- a. the same slot on the same album, or the same title on another copy of it
    select m.song_key, m.target, m.uri into hit
    from _t m
    where m.bucket = x.bucket and m.uri <> x.uri and not m.pinned
      and (m.song_key is not null or m.target is not null)
      and m.target is distinct from x.uri
      and (   (m.album_id = x.album_id and m.disc = x.disc and m.pos = x.pos)
           or (m.canonical_id = x.canonical_id and m.album_id <> x.album_id and m.guests = x.guests
               and abs(m.ms - x.ms) <= length_tolerance_ms
               and ((m.disc = x.disc and m.pos = x.pos)
                    or not exists (select 1 from _t d
                                   where d.bucket = x.bucket
                                     and (   (d.album_id = x.album_id and d.uri <> x.uri)
                                          or (d.album_id = m.album_id and d.uri <> m.uri))))))
    order by (m.album_id = x.album_id) desc, (m.song_key is not null) desc, m.released, m.uri
    limit 1;

    -- b. an automatic group whose anchor is close enough, then a track the
    --    curator already placed (which carries its new twins along)
    if not found and not song_title_is_generic(x.title) then
      select case when m.decided then null else m.song_key end as song_key, m.target, m.uri into hit
      from _t m
      where m.bucket = x.bucket and m.uri <> x.uri and not m.pinned
        and (m.song_key = m.uri or m.decided)
        and m.target is distinct from x.uri
        and m.guests = x.guests
        and abs(m.ms - x.ms) <= length_tolerance_ms
        and not exists (select 1 from _t s
                        where s.bucket = x.bucket and s.album_id = x.album_id and s.uri <> x.uri
                          and (s.song_key = m.uri or s.uri = m.uri))
      order by m.decided, abs(m.ms - x.ms), m.released, m.uri
      limit 1;
    end if;

    if found and hit.uri is not null then
      if hit.song_key is not null then
        update _t set song_key = hit.song_key where uri = x.uri;
      else
        update _t set target = hit.uri where uri = x.uri;
      end if;
      continue;
    end if;

    -- c. a new song; list it if another version of the title is already there
    update _t set song_key = uri where uri = x.uri;
    if exists (select 1 from _t m where m.bucket = x.bucket and m.uri <> x.uri
                 and not m.settled and (m.decided or m.song_key = m.uri)) then
      insert into _rev
      select x.uri, m.uri,
             case when song_title_is_generic(x.title) then 'generic title'
                  when m.ms is null or x.ms is null then 'no length'
                  when abs(m.ms - x.ms) > length_tolerance_ms then 'length'
                  when m.guests <> x.guests then 'guest credit'
                  else 'same album' end
      from _t m
      where m.bucket = x.bucket and m.uri <> x.uri and (m.decided or m.song_key = m.uri)
      order by abs(m.ms - x.ms) nulls last, m.released, m.uri
      limit 1;
    end if;
  end loop;

  -- follow decisions to the song they point at
  loop
    loop
      update _t a set song_key = o.song_key
      from _t o where o.uri = a.target and a.song_key is null and o.song_key is not null;
      exit when not found;
    end loop;
    update _t set song_key = uri where uri = (select min(uri) from _t where song_key is null);
    exit when not found;
  end loop;

  -- ---- 3. editions of the same album ------------------------------------------
  -- Works on canonical albums. A one-track release or a single never joins an
  -- album of the same name by itself.

  update _a set fam = coalesce(artist_id, id) || '|' || album_base_name(name)
  where id = canonical_id and total <> 1;
  update _a set fam = null
  where type = 'single' and fam in (select fam from _a where fam is not null and type <> 'single');
  update _a set fam = 'solo:' || id where id = canonical_id and fam is null;

  for x in
    select a.canonical_id as id, tgt.canonical_id as tgt, o.is_base, o.decided_at,
           o.family_album_id = o.album_id as alone
    from edition_overrides o
    join _a a on a.id = o.album_id
    left join _a tgt on tgt.id = o.family_album_id
    order by o.decided_at, o.album_id
  loop
    if x.alone then
      update _a set fam = 'solo:' || id, fam_target = null where id = x.id;
    elsif x.tgt <> x.id then  -- equal once the two turn out to be copies: nothing to link
      update _a set fam = null, fam_target = x.tgt where id = x.id;
    end if;
    if x.is_base then
      update _a set base_decided = true, base_at = x.decided_at where id = x.id;
    end if;
  end loop;
  loop
    loop
      update _a a set fam = o.fam
      from _a o where o.id = a.fam_target and a.fam is null and o.fam is not null;
      exit when not found;
    end loop;
    update _a set fam = 'solo:' || id
    where id = (select min(id) from _a where id = canonical_id and fam is null);
    exit when not found;
  end loop;

  update _a a set fam_target = f.base
  from (
    select distinct on (fam) fam, id as base from _a
    where id = canonical_id
    order by fam, base_decided desc, base_at desc nulls last, (type = 'album') desc, total,
             (album_base_name(name) = song_tidy(name)) desc, first_released, id) f
  where f.fam = a.fam and a.id = a.canonical_id;

  -- ---- 4. home albums -----------------------------------------------------------

  create temporary table _home on commit drop as
  with cand as (
    select distinct t.song_key, a.id, a.total, a.first_released, a.fam_target as base,
           case a.type when 'album' then 0 when 'compilation' then 2 else 1 end as rank
    from _t t join _a a on a.id = t.canonical_id
  ), tier as (
    select * from (select c.*, min(rank) over (partition by song_key) as best from cand c) q
    where rank = best
  )
  select distinct on (c.song_key) c.song_key, c.id as album_id
  from tier c
  -- an edition never beats its own base when the song is on both
  where c.id = c.base
     or not exists (select 1 from tier o where o.song_key = c.song_key and o.id = c.base)
  order by c.song_key, c.first_released, c.total, c.id;

  -- ---- write back what changed ------------------------------------------------

  update tracks t set song_key = w.song_key
  from _t w where w.uri = t.uri and t.song_key is distinct from w.song_key;

  update albums al set canonical_id = a.canonical_id, family_key = c.fam_target
  from _a a join _a c on c.id = a.canonical_id
  where a.id = al.id
    and (al.canonical_id is distinct from a.canonical_id or al.family_key is distinct from c.fam_target);

  delete from songs s where not exists (select 1 from _t t where t.uri = s.song_key and t.song_key = t.uri);
  insert into songs (song_key, name, primary_artist_id, home_album_id)
  select k.uri, coalesce(nullif(disp.name, ''), '(unknown)'), k.artist_id, h.album_id
  from _t k
  left join _home h on h.song_key = k.uri
  left join lateral (
    select m.name from _t m
    where m.song_key = k.uri
    order by (m.canonical_id = h.album_id) desc nulls last, (m.uri = k.uri) desc, m.uri limit 1) disp on true
  where k.song_key = k.uri
  on conflict (song_key) do update set
    name = excluded.name, primary_artist_id = excluded.primary_artist_id,
    home_album_id = excluded.home_album_id
  where (songs.name, songs.primary_artist_id, songs.home_album_id)
        is distinct from (excluded.name, excluded.primary_artist_id, excluded.home_album_id);

  delete from song_reviews;
  insert into song_reviews (song_key, against_key, reason)
  select r.song_key, o.song_key, r.reason
  from _rev r join _t o on o.uri = r.against join _t s on s.uri = r.song_key
  where s.song_key = r.song_key and o.song_key <> r.song_key;

  return jsonb_build_object(
    'tracks',  (select count(*) from _t),
    'songs',   (select count(*) from songs),
    'reviews', (select count(*) from song_reviews),
    'albums',  (select count(distinct canonical_id) from _a),
    'album_copies', (select count(*) from _a where id <> canonical_id));
end $$;

-- ---------------------------------------------------------------------------
-- Data the rules rely on
-- ---------------------------------------------------------------------------

-- album type, where a live play recorded it
update albums a set album_type = p.type
from (
  select distinct on (raw->'track'->'album'->>'id')
         raw->'track'->'album'->>'id' as id, raw->'track'->'album'->>'album_type' as type
  from plays
  where source = 'live' and raw->'track'->'album'->>'album_type' is not null
  order by 1, played_at desc) p
where p.id = a.id and a.album_type is null;

-- Tracks with two primary artists: the album artist was added on top of the
-- track's own first artist (old upsertAlbum bug). Keep the track's own.
delete from track_artists ta
using tracks t, albums al
where ta.role = 'primary' and t.uri = ta.track_uri and al.id = t.album_id
  and ta.artist_id = al.primary_artist_id
  and exists (select 1 from track_artists o
              where o.track_uri = ta.track_uri and o.role = 'primary' and o.artist_id <> ta.artist_id);

commit;

-- Golf admin: two marks the editing pages need.
-- Additive: the site from before this migration keeps working.

begin;
set search_path = public;

-- Show the state outline instead of the aerial view: a closed course may now
-- be houses or bare ground.
alter table golf_courses add column aerial_hidden boolean not null default false;

-- When "Find positions" last asked for this course, so it can stop and carry on.
alter table golf_ranking_entries add column position_checked_at timestamptz;

commit;

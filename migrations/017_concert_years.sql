-- Years the curator saw an album live, set in the rating form and shown as
-- one "Saw in concert 2024, 2025" badge on the album and its artist. Belongs to
-- the review, so a package shares it.
--
-- Additive: the site from before this migration keeps working. Run it before
-- deploying the site that reads the column. Safe to run twice.

set search_path = public;

alter table reviews
  add column if not exists concert_years int[] not null default '{}'
    constraint reviews_concert_years_check
    check (1900 <= all (concert_years) and 2100 >= all (concert_years));

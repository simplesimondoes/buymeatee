-- ---------------------------------------------------------------------------
-- English split into en-gb / en-us (ADR-028).
--
-- The single 'en' locale served British spellings, en-GB date order and en-GB
-- currency formatting to every English speaker — so a US supporter was shown
-- "US$10.00" and "4 March 2026". 'en' is retired in favour of two regional
-- variants; en-gb keeps the existing content and en-us overrides only what
-- differs.
--
-- The allowlists from 20260725160000 must be replaced, not extended, because
-- 'en' is no longer a locale the app can render. Order matters: drop the old
-- constraint, migrate the data, then add the new one — 'en-gb' would violate
-- the old check, and 'en' would violate the new one.
-- ---------------------------------------------------------------------------

-- 1. profiles.preferred_locale ---------------------------------------------

alter table public.profiles
  drop constraint if exists profiles_preferred_locale_check;

update public.profiles
  set preferred_locale = 'en-gb'
  where preferred_locale = 'en';

alter table public.profiles
  add constraint profiles_preferred_locale_check
  check (
    preferred_locale is null
    or preferred_locale in
      ('en-gb','en-us','de','fr','es','it','ja','ko','pt')
  );

-- 2. gifts.locale ----------------------------------------------------------

alter table public.gifts
  drop constraint if exists gifts_locale_check;

-- Supporter language captured at checkout. Historic rows recorded 'en' when
-- that meant British English, so en-gb is the honest mapping.
update public.gifts
  set locale = 'en-gb'
  where locale = 'en';

alter table public.gifts
  add constraint gifts_locale_check
  check (
    locale is null
    or locale in ('en-gb','en-us','de','fr','es','it','ja','ko','pt')
  );

comment on column public.profiles.preferred_locale is
  'Chosen UI language. NULL means never chose; renderers fall back to the source locale (en-gb).';
comment on column public.gifts.locale is
  'Supporter UI language at checkout, for their receipt email. NULL falls back to en-gb.';

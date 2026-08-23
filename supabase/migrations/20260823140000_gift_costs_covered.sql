-- ---------------------------------------------------------------------------
-- Cover-the-costs choice (ADR-027).
--
-- Fees are added on top by default, so the recipient receives the whole gift.
-- A supporter may decline, in which case they pay exactly the amount they chose
-- and the RECIPIENT absorbs the platform fee and card processing — the platform
-- never absorbs it, because on a small gift Stripe's fixed component exceeds
-- the platform fee and the charge would settle at a loss.
--
-- Both modes still satisfy gifts_total_consistent and
-- gifts_application_fee_consistent: `gift_amount` always means "what the
-- recipient receives", so declining lowers the gift rather than raising the
-- total. Existing rows were all fees-on-top, which is exactly what the default
-- records, so the backfill is honest.
-- ---------------------------------------------------------------------------

alter table public.gifts
  add column costs_covered boolean not null default true;

comment on column public.gifts.costs_covered is
  'True when the supporter covered fees on top (recipient receives the full gift). False when the recipient absorbed them. Wish-list gifts are always true (ADR-018 requires the item price to arrive intact).';

-- Wish-list funding is outright: the recipient must receive the item's full
-- price, so those gifts may never be created in the declined mode. Enforced in
-- the database as well as in lib/payments/gifts.ts.
alter table public.gifts
  add constraint gifts_wishlist_requires_covered_costs
  check (wishlist_item_id is null or costs_covered);

create index gifts_costs_covered_idx
  on public.gifts (costs_covered, livemode)
  where status in (
    'paid', 'partially_refunded', 'refunded',
    'disputed', 'dispute_won', 'dispute_lost'
  );

-- ---------------------------------------------------------------------------
-- Gift settlements — what Stripe ACTUALLY charged, per gift.
--
-- The fee model in lib/payments/config.ts is a blended commercial assumption
-- (a single percentage standing in for domestic, commercial, EEA, international
-- and currency-converted cards). Until now nothing recorded the real cost, so
-- the assumption could not be validated: `gifts.payment_handling_amount` is
-- only ever what we *expected* Stripe to take.
--
-- This table records the truth, read from the charge's balance transaction by
-- the verified webhook path. It is deliberately NOT columns on `gifts`:
-- `gifts` carries a "Recipients can view gifts sent to them" RLS policy, so
-- adding fee columns there would publish the platform's per-transaction margin
-- to every creator. Settlement data is platform-internal, so it lives in its
-- own table with no client grants at all.
--
-- Invariant: a row exists only once the real fee is known. Paid gifts with no
-- settlement row are the backfill queue (reconciliation picks them up).
-- ---------------------------------------------------------------------------

create table public.gift_settlements (
  id                            uuid primary key default gen_random_uuid(),
  gift_id                       uuid not null unique
                                  references public.gifts (id) on delete cascade,
  -- Denormalised from the gift so this table can be aggregated without a join.
  -- All three are immutable once a gift is paid.
  currency                      public.payment_currency not null,
  livemode                      boolean not null,
  fee_model_version             text not null,

  -- What the fee model assumed at checkout, captured point-in-time so a later
  -- pricing change cannot rewrite history.
  assumed_handling_amount       integer not null check (assumed_handling_amount >= 0),
  application_fee_amount        integer not null check (application_fee_amount >= 0),

  -- What Stripe actually took. `stripe_fee_amount` is the whole processing
  -- charge on the platform's balance transaction for this charge.
  stripe_balance_transaction_id text not null unique,
  stripe_fee_amount             integer not null check (stripe_fee_amount >= 0),
  stripe_net_amount             integer not null,

  -- The platform's true margin: what we kept minus what Stripe took. Negative
  -- is meaningful (and is exactly the signal this table exists to surface), so
  -- it carries no non-negative check.
  platform_margin_amount        integer
    generated always as (application_fee_amount - stripe_fee_amount) stored,

  captured_at                   timestamptz not null default now(),
  created_at                    timestamptz not null default now(),
  updated_at                    timestamptz not null default now()
);

comment on table public.gift_settlements is
  'Actual Stripe cost per gift, written ONLY by the verified webhook/reconciliation path. Service-role only: never exposed to creators or supporters.';
comment on column public.gift_settlements.assumed_handling_amount is
  'gifts.payment_handling_amount at checkout — compare against stripe_fee_amount to validate the fee model.';
comment on column public.gift_settlements.platform_margin_amount is
  'application_fee_amount - stripe_fee_amount. Negative means this gift lost money.';

create index gift_settlements_currency_idx
  on public.gift_settlements (currency, livemode, captured_at desc);

create trigger gift_settlements_set_updated_at
  before update on public.gift_settlements
  for each row execute function public.set_updated_at();

alter table public.gift_settlements enable row level security;
-- Deliberately no RLS policies: service-role access only.
revoke all on public.gift_settlements from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Backfill queue
--
-- Paid gifts with no settlement row yet. Expressed as a function rather than
-- assembled in application code so the anti-join happens in Postgres: the
-- alternative (fetch every settled gift id, then filter with a NOT IN) grows an
-- unbounded id list into the query string and cannot page past a fully-settled
-- prefix. This is O(missing), oldest first, so a capped run always progresses.
-- ---------------------------------------------------------------------------

create or replace function public.gifts_missing_settlement(
  p_livemode boolean,
  p_limit integer default 100
)
returns setof public.gifts
language sql
stable
security definer
set search_path = public
as $$
  select g.*
  from public.gifts g
  where g.livemode = p_livemode
    and g.stripe_charge_id is not null
    and g.status in (
      'paid', 'partially_refunded', 'refunded',
      'disputed', 'dispute_won', 'dispute_lost'
    )
    and not exists (
      select 1 from public.gift_settlements s where s.gift_id = g.id
    )
  order by g.created_at asc
  limit greatest(p_limit, 0);
$$;

comment on function public.gifts_missing_settlement(boolean, integer) is
  'Paid gifts awaiting settlement capture, oldest first. Service-role only.';

-- SECURITY DEFINER reads whole gift rows, so no client role may call it.
revoke execute on function public.gifts_missing_settlement(boolean, integer)
  from anon, authenticated;

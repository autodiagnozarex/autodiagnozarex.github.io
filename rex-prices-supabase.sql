-- AUTODIAGNOZA.REX: dynamic product prices
-- Safe additive migration: existing stock and order data remain unchanged.

ALTER TABLE public.product_stock
  ADD COLUMN IF NOT EXISTS regular_price numeric(10,2),
  ADD COLUMN IF NOT EXISTS sale_price numeric(10,2);

-- Set the current storefront prices as the regular prices only where no price exists yet.
UPDATE public.product_stock
SET regular_price = CASE product_id
  WHEN 'delphi-ds150e' THEN 65.00
  WHEN 'bmw-enet' THEN 40.00
  WHEN 'vag-kkl' THEN 20.00
  WHEN 'vcds-hex-v2' THEN 45.00
  ELSE regular_price
END
WHERE regular_price IS NULL;

-- No sale price is set by default. Add one from REX ADMIN when you want a discount.

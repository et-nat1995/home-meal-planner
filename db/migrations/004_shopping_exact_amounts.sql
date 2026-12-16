-- Individually valid bigint fractions may produce larger exact aggregate values.
-- Retain integer-only, finite components, with no rounding during conversion.
ALTER TABLE shopping_items
  ALTER COLUMN quantity_numerator TYPE numeric,
  ALTER COLUMN quantity_denominator TYPE numeric,
  ADD CONSTRAINT shopping_items_integral_quantity
    CHECK (
      quantity_numerator = trunc(quantity_numerator)
      AND quantity_denominator = trunc(quantity_denominator)
      AND quantity_numerator < 'Infinity'::numeric
      AND quantity_denominator < 'Infinity'::numeric
    );

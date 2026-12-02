-- PostgreSQL. Apply after the existing household/auth foundation.
-- The migration runner supplies the transaction and records this migration.
-- We use the existing household ID as the tenant key and leave identity intact.

CREATE TABLE ingredients (
  household_id text NOT NULL REFERENCES household(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  normalized_key text NOT NULL CHECK (btrim(normalized_key) <> ''),
  name text NOT NULL CHECK (btrim(name) <> ''),
  category text NOT NULL DEFAULT 'misc'
    CHECK (category IN ('protein', 'carb', 'dairy', 'veg', 'fruit', 'misc')),
  PRIMARY KEY (household_id, id),
  UNIQUE (household_id, normalized_key)
);

CREATE TABLE recipes (
  household_id text NOT NULL REFERENCES household(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  current_version integer NOT NULL DEFAULT 1 CHECK (current_version > 0),
  archived_at timestamptz,
  PRIMARY KEY (household_id, id)
);

CREATE TABLE recipe_revisions (
  household_id text NOT NULL,
  recipe_id uuid NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  title text NOT NULL CHECK (btrim(title) <> ''),
  notes text,
  yield_text text,
  tags text[] NOT NULL DEFAULT '{}',
  source_url text,
  source_description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (household_id, recipe_id, version),
  FOREIGN KEY (household_id, recipe_id) REFERENCES recipes(household_id, id)
);
-- Allows a recipe and its initial revision to be created atomically.
ALTER TABLE recipes ADD CONSTRAINT recipes_current_version_fkey
  FOREIGN KEY (household_id, id, current_version)
  REFERENCES recipe_revisions(household_id, recipe_id, version)
  DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE recipe_ingredient_lines (
  household_id text NOT NULL,
  recipe_id uuid NOT NULL,
  version integer NOT NULL,
  line_id uuid NOT NULL DEFAULT gen_random_uuid(),
  position integer NOT NULL CHECK (position > 0),
  raw_text text NOT NULL CHECK (btrim(raw_text) <> ''),
  ingredient_id uuid,
  quantity_numerator bigint,
  quantity_denominator bigint,
  original_unit text,
  unit_code text,
  prep_note text,
  PRIMARY KEY (household_id, recipe_id, version, line_id),
  UNIQUE (household_id, recipe_id, version, position),
  FOREIGN KEY (household_id, recipe_id, version) REFERENCES recipe_revisions,
  FOREIGN KEY (household_id, ingredient_id) REFERENCES ingredients(household_id, id),
  CHECK ((quantity_numerator IS NULL) = (quantity_denominator IS NULL)),
  CHECK (quantity_numerator >= 0 AND quantity_denominator > 0)
);

CREATE TABLE recipe_steps (
  household_id text NOT NULL,
  recipe_id uuid NOT NULL,
  version integer NOT NULL,
  position integer NOT NULL CHECK (position > 0),
  instruction text NOT NULL CHECK (btrim(instruction) <> ''),
  PRIMARY KEY (household_id, recipe_id, version, position),
  FOREIGN KEY (household_id, recipe_id, version) REFERENCES recipe_revisions
);

CREATE TABLE week_plans (
  household_id text NOT NULL REFERENCES household(id),
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  week_start date NOT NULL CHECK (EXTRACT(ISODOW FROM week_start) = 1),
  time_zone text NOT NULL CHECK (btrim(time_zone) <> ''),
  editable_until timestamptz NOT NULL,
  finalized_at timestamptz,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  PRIMARY KEY (household_id, id),
  UNIQUE (household_id, week_start),
  CHECK (editable_until = ((week_start + 7)::timestamp AT TIME ZONE time_zone)),
  CHECK (finalized_at < editable_until)
);

CREATE TABLE plan_slots (
  household_id text NOT NULL,
  plan_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  day_offset smallint NOT NULL CHECK (day_offset BETWEEN 0 AND 3),
  recipe_id uuid,
  recipe_version integer,
  note text CHECK (btrim(note) <> ''),
  locked boolean NOT NULL DEFAULT false,
  PRIMARY KEY (household_id, plan_id, id),
  UNIQUE (household_id, plan_id, day_offset),
  FOREIGN KEY (household_id, plan_id) REFERENCES week_plans(household_id, id),
  FOREIGN KEY (household_id, recipe_id, recipe_version) REFERENCES recipe_revisions,
  CHECK ((recipe_id IS NULL) = (recipe_version IS NULL)),
  CHECK (recipe_id IS NULL OR note IS NULL)
);
CREATE INDEX plan_slots_recipe_idx ON plan_slots (household_id, recipe_id) WHERE recipe_id IS NOT NULL;

CREATE TABLE shopping_lists (
  household_id text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  PRIMARY KEY (household_id, id),
  UNIQUE (household_id, plan_id),
  UNIQUE (household_id, id, plan_id),
  FOREIGN KEY (household_id, plan_id) REFERENCES week_plans(household_id, id)
);

CREATE TABLE shopping_contributions (
  household_id text NOT NULL,
  list_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  slot_id uuid NOT NULL,
  recipe_id uuid NOT NULL,
  recipe_version integer NOT NULL,
  line_id uuid NOT NULL,
  retired_at timestamptz,
  PRIMARY KEY (household_id, list_id, id),
  FOREIGN KEY (household_id, list_id, plan_id) REFERENCES shopping_lists(household_id, id, plan_id),
  FOREIGN KEY (household_id, plan_id, slot_id) REFERENCES plan_slots,
  FOREIGN KEY (household_id, recipe_id, recipe_version, line_id) REFERENCES recipe_ingredient_lines
);
CREATE UNIQUE INDEX shopping_contributions_active_identity
  ON shopping_contributions (household_id, list_id, slot_id, recipe_id, line_id)
  WHERE retired_at IS NULL;

CREATE TABLE shopping_items (
  household_id text NOT NULL,
  list_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('calculated', 'manual')),
  ingredient_id uuid,
  label text NOT NULL CHECK (btrim(label) <> ''),
  unit_code text,
  quantity_numerator bigint,
  quantity_denominator bigint,
  category text NOT NULL DEFAULT 'misc'
    CHECK (category IN ('protein', 'carb', 'dairy', 'veg', 'fruit', 'misc')),
  retired_at timestamptz,
  PRIMARY KEY (household_id, list_id, id),
  UNIQUE (household_id, list_id, id, kind),
  FOREIGN KEY (household_id, list_id) REFERENCES shopping_lists(household_id, id),
  FOREIGN KEY (household_id, ingredient_id) REFERENCES ingredients(household_id, id),
  CHECK ((quantity_numerator IS NULL) = (quantity_denominator IS NULL)),
  CHECK (quantity_numerator >= 0 AND quantity_denominator > 0)
);

CREATE TABLE shopping_item_contributions (
  household_id text NOT NULL,
  list_id uuid NOT NULL,
  item_id uuid NOT NULL,
  item_kind text NOT NULL DEFAULT 'calculated' CHECK (item_kind = 'calculated'),
  contribution_id uuid NOT NULL,
  PRIMARY KEY (household_id, list_id, item_id, contribution_id),
  UNIQUE (household_id, list_id, contribution_id),
  FOREIGN KEY (household_id, list_id, item_id, item_kind)
    REFERENCES shopping_items(household_id, list_id, id, kind),
  FOREIGN KEY (household_id, list_id, contribution_id) REFERENCES shopping_contributions
);

CREATE TABLE shopping_item_decisions (
  household_id text NOT NULL,
  list_id uuid NOT NULL,
  item_id uuid NOT NULL,
  on_hand boolean NOT NULL DEFAULT false,
  purchased boolean NOT NULL DEFAULT false,
  excluded boolean NOT NULL DEFAULT false,
  override_numerator bigint,
  override_denominator bigint,
  override_category text CHECK (override_category IN ('protein', 'carb', 'dairy', 'veg', 'fruit', 'misc')),
  PRIMARY KEY (household_id, list_id, item_id),
  FOREIGN KEY (household_id, list_id, item_id) REFERENCES shopping_items,
  CHECK ((override_numerator IS NULL) = (override_denominator IS NULL)),
  CHECK (override_numerator >= 0 AND override_denominator > 0)
);

CREATE TABLE shopping_reviews (
  household_id text NOT NULL,
  list_id uuid NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  target_item_id uuid,
  removed_item_id uuid,
  opened_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  PRIMARY KEY (household_id, list_id, id),
  FOREIGN KEY (household_id, list_id) REFERENCES shopping_lists(household_id, id),
  FOREIGN KEY (household_id, list_id, target_item_id) REFERENCES shopping_items,
  FOREIGN KEY (household_id, list_id, removed_item_id) REFERENCES shopping_items,
  CHECK ((target_item_id IS NULL) <> (removed_item_id IS NULL)),
  CHECK (resolved_at >= opened_at)
);
CREATE UNIQUE INDEX shopping_reviews_one_open_target
  ON shopping_reviews (household_id, list_id, target_item_id)
  WHERE target_item_id IS NOT NULL AND resolved_at IS NULL;
CREATE UNIQUE INDEX shopping_reviews_one_open_removal
  ON shopping_reviews (household_id, list_id, removed_item_id)
  WHERE removed_item_id IS NOT NULL AND resolved_at IS NULL;

CREATE TABLE shopping_review_contexts (
  household_id text NOT NULL,
  list_id uuid NOT NULL,
  review_id uuid NOT NULL,
  predecessor_item_id uuid NOT NULL,
  source_list_revision integer NOT NULL CHECK (source_list_revision > 0),
  -- Copy the old totals/sources/decisions here before modifying current rows.
  snapshot jsonb NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  PRIMARY KEY (household_id, list_id, review_id, predecessor_item_id, source_list_revision),
  FOREIGN KEY (household_id, list_id, review_id) REFERENCES shopping_reviews,
  FOREIGN KEY (household_id, list_id, predecessor_item_id) REFERENCES shopping_items
);

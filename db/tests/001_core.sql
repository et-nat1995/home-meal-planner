-- Run after 001_core.sql. All fixtures are synthetic and rolled back.
BEGIN;
DO $$
DECLARE
  h1 text := 'core-first-household';
  h2 text := 'core-other-household';
  r1 uuid := '00000000-0000-0000-0000-000000000003';
  food uuid := '00000000-0000-0000-0000-000000000004';
  plan uuid;
  slot uuid;
  list uuid;
  line uuid;
  manual uuid;
  contribution uuid;
BEGIN
  INSERT INTO household (id, name, time_zone) VALUES
    (h1, 'First test household', 'America/Phoenix'),
    (h2, 'Other test household', 'America/New_York');
  INSERT INTO ingredients (household_id, id, normalized_key, name)
    VALUES (h1, food, 'flour', 'Flour');
  INSERT INTO recipes (household_id,id) VALUES (h1,r1);
  INSERT INTO recipe_revisions (household_id,recipe_id,version,title)
    VALUES (h1,r1,1,'Flatbread');
  SET CONSTRAINTS ALL IMMEDIATE;

  INSERT INTO recipe_ingredient_lines
    (household_id,recipe_id,version,position,raw_text,ingredient_id,quantity_numerator,quantity_denominator,unit_code)
    VALUES (h1,r1,1,1,'1/2 cup flour',food,1,2,'cup') RETURNING line_id INTO line;
  INSERT INTO week_plans (household_id,week_start,time_zone,editable_until,finalized_at)
    VALUES (h1,'2026-11-30','America/Phoenix','2026-12-07T07:00:00Z','2026-11-30T17:00:00Z')
    RETURNING id INTO plan;
  INSERT INTO plan_slots (household_id,plan_id,day_offset,recipe_id,recipe_version)
    VALUES (h1,plan,0,r1,1) RETURNING id INTO slot;
  INSERT INTO shopping_lists (household_id,plan_id) VALUES (h1,plan) RETURNING id INTO list;
  INSERT INTO shopping_contributions (household_id,list_id,plan_id,slot_id,recipe_id,recipe_version,line_id)
    VALUES (h1,list,plan,slot,r1,1,line) RETURNING id INTO contribution;
  INSERT INTO shopping_items (household_id,list_id,kind,label)
    VALUES (h1,list,'manual','Flour') RETURNING id INTO manual;

  BEGIN
    INSERT INTO shopping_lists (household_id,plan_id) VALUES (h2,plan);
    RAISE EXCEPTION 'Cross-household shopping list unexpectedly accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    UPDATE recipe_ingredient_lines SET quantity_denominator=0 WHERE line_id=line;
    RAISE EXCEPTION 'Zero denominator unexpectedly accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE recipe_ingredient_lines SET quantity_numerator=NULL WHERE line_id=line;
    RAISE EXCEPTION 'Incomplete rational quantity unexpectedly accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    UPDATE week_plans SET editable_until='2026-12-07T00:00:00Z' WHERE id=plan;
    RAISE EXCEPTION 'Incorrect Phoenix cutoff unexpectedly accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO shopping_item_contributions (household_id,list_id,item_id,contribution_id)
      VALUES (h1,list,manual,contribution);
    RAISE EXCEPTION 'Calculated contribution linked to a manual item';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
  BEGIN
    UPDATE recipes SET current_version=2 WHERE household_id=h1 AND id=r1;
    RAISE EXCEPTION 'Nonexistent recipe revision unexpectedly accepted';
  EXCEPTION WHEN foreign_key_violation THEN NULL;
  END;
END
$$;
ROLLBACK;

-- Leave existing household choices unspecified; the app can show its default.
ALTER TABLE household
  ADD COLUMN calendar_scheme text CHECK (calendar_scheme IN ('israel', 'diaspora'));

-- Existing definitions have no edit history. A creation date would misstate their last edit.
ALTER TABLE forms ADD COLUMN updated_at timestamptz;
ALTER TABLE forms ALTER COLUMN updated_at SET DEFAULT now();

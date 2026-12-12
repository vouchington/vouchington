DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_story_posts__prompt_version'
  ) THEN
    ALTER TABLE story_posts
      ADD CONSTRAINT fk_story_posts__prompt_version
      FOREIGN KEY (prompt_version_id) REFERENCES classifier_prompt_versions (id)
      ON DELETE RESTRICT NOT VALID;
  END IF;
END $$;
ALTER TABLE story_posts VALIDATE CONSTRAINT fk_story_posts__prompt_version;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'fk_ai_usage_records__prompt_version'
  ) THEN
    ALTER TABLE ai_usage_records
      ADD CONSTRAINT fk_ai_usage_records__prompt_version
      FOREIGN KEY (prompt_version_id) REFERENCES classifier_prompt_versions (id)
      ON DELETE RESTRICT NOT VALID;
  END IF;
END $$;
ALTER TABLE ai_usage_records VALIDATE CONSTRAINT fk_ai_usage_records__prompt_version;

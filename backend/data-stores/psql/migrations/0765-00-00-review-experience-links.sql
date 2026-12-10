CREATE TABLE IF NOT EXISTS review_experience_links (
  review_post_id UUID NOT NULL,
  experience_post_id UUID NOT NULL,
  PRIMARY KEY (review_post_id, experience_post_id),
  CONSTRAINT review_experience_links_distinct_posts CHECK (review_post_id <> experience_post_id)
);

ALTER TABLE review_experience_links
  ADD CONSTRAINT review_experience_links_review_post_id_fkey
  FOREIGN KEY (review_post_id) REFERENCES posts (id) ON DELETE CASCADE NOT VALID,
  ADD CONSTRAINT review_experience_links_experience_post_id_fkey
  FOREIGN KEY (experience_post_id) REFERENCES experiences (post_id) ON DELETE CASCADE NOT VALID;

CREATE INDEX IF NOT EXISTS idx_review_experience_links__experience_post_id
ON review_experience_links (experience_post_id);

COMMENT ON TABLE review_experience_links IS 'Experiences selected by the review author. Links are removed when either referenced record is purged.';
COMMENT ON COLUMN review_experience_links.review_post_id IS 'Review whose author selected the experience.';
COMMENT ON COLUMN review_experience_links.experience_post_id IS 'Experience selected as support for the review.';

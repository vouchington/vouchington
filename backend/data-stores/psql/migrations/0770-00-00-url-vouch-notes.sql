-- Retained until the author clears the note, removes the vouch, or erases the account,
-- or a moderator removes the note. Reports retain their own snapshot.
CREATE TABLE IF NOT EXISTS url_vouch_notes (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  url_id UUID NOT NULL REFERENCES urls(id) ON DELETE CASCADE,
  note TEXT NOT NULL CHECK (length(note) BETWEEN 1 AND 2000 AND note = btrim(note)),
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  UNIQUE (user_id, url_id)
);

CREATE INDEX IF NOT EXISTS idx_url_vouch_notes__url_id ON url_vouch_notes (url_id);

COMMENT ON TABLE url_vouch_notes IS 'Public explanations for live URL vouches. Redirects group addresses at read time.';
COMMENT ON COLUMN url_vouch_notes.user_id IS 'Author and subject of the live vouch.';
COMMENT ON COLUMN url_vouch_notes.url_id IS 'Vouched address matching the relation object, even after a redirect.';
COMMENT ON COLUMN url_vouch_notes.note IS 'Moderated plain text shown alongside the named voucher.';

CREATE UNIQUE INDEX IF NOT EXISTS idx_memberships__id_user_id ON memberships (id, user_id);

CREATE TABLE IF NOT EXISTS community_classifier_slots (
  community_id UUID NOT NULL,
  membership_id UUID NOT NULL,
  user_id UUID NOT NULL,
  slot_number SMALLINT NOT NULL,
  CONSTRAINT community_classifier_slots_pkey PRIMARY KEY (community_id),
  CONSTRAINT community_classifier_slots_user_number_key UNIQUE (user_id, slot_number),
  CONSTRAINT community_classifier_slots_number_check CHECK (slot_number > 0)
);

ALTER TABLE community_classifier_slots
  ADD CONSTRAINT fk_community_classifier_slots__community
    FOREIGN KEY (community_id) REFERENCES communities (id) ON DELETE CASCADE NOT VALID,
  ADD CONSTRAINT fk_community_classifier_slots__membership_user
    FOREIGN KEY (membership_id, user_id) REFERENCES memberships (id, user_id) ON DELETE CASCADE NOT VALID;

CREATE INDEX IF NOT EXISTS idx_community_classifier_slots__membership_id_user_id
  ON community_classifier_slots (membership_id, user_id);

COMMENT ON TABLE community_classifier_slots IS 'Moderator allocations read by classifier dispatch and settings. Kept until release, reuse, or purge of the community or membership. Eligibility is checked at read time.';
COMMENT ON COLUMN community_classifier_slots.community_id IS 'Community sharing one allocation across its classifiers and moderators.';
COMMENT ON COLUMN community_classifier_slots.membership_id IS 'Membership projection that supplied the allocation.';
COMMENT ON COLUMN community_classifier_slots.user_id IS 'Moderator spending the slot, constrained to the membership owner.';
COMMENT ON COLUMN community_classifier_slots.slot_number IS 'Position in the moderator’s paid slot inventory. Concurrent claims for the same position have one winner.';

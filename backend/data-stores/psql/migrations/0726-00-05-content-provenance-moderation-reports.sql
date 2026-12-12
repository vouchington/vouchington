ALTER TABLE moderation_reports
  ADD CONSTRAINT moderation_reports_created_via_oauth_client_id_fkey
  FOREIGN KEY (created_via_oauth_client_id) REFERENCES oauth_clients(id) ON DELETE RESTRICT
  NOT VALID;
ALTER TABLE moderation_reports
  VALIDATE CONSTRAINT moderation_reports_created_via_oauth_client_id_fkey;

CREATE OR REPLACE TRIGGER trigger_moderation_reports_content_provenance_immutable
  AFTER UPDATE ON moderation_reports
  FOR EACH ROW
  WHEN (
    OLD.created_via IS DISTINCT FROM NEW.created_via
    OR OLD.created_via_oauth_client_id IS DISTINCT FROM NEW.created_via_oauth_client_id
  )
  EXECUTE FUNCTION fn_reject_mutation();

COMMENT ON COLUMN moderation_reports.created_via IS 'Immutable channel that created the row; NULL for rows written before content provenance tracking.';
COMMENT ON COLUMN moderation_reports.created_via_oauth_client_id IS 'Immutable OAuth client that created the row through the API or MCP; NULL for session, API-key, and system writes.';

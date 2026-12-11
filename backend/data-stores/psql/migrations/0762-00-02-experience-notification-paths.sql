-- Retain the post identifier and any reply suffix on existing inbox links.
UPDATE notifications
SET target_path = regexp_replace(target_path, '^/data-points?/', '/experience/')
WHERE entity_type = 'post' AND target_path ~ '^/data-points?/';

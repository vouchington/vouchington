-- Run on the seed server just before it stops. Writes two files into the data directory for
-- explain-analyze-seeded-data-directory.sh:
--   explain-deferred-index-files: the btree index files the archive carries empty.
--   explain-rebuild-indexes.sql: rebuilds those indexes on the shard's server.
-- B-tree pages were over half of the compressed archive, and rebuilding them takes seconds (#8641).
-- A rebuild also rewrites its table's relpages, reltuples and visibility counts, which would
-- replace the statistics the seed left (some tables are deliberately or incidentally unanalyzed),
-- so the script puts the seeded values back.
\set ON_ERROR_STOP on
SELECT coalesce(array_agg(index_class.oid), '{}')::text AS deferred
FROM pg_class AS index_class
JOIN pg_am ON pg_am.oid = index_class.relam
JOIN pg_index ON pg_index.indexrelid = index_class.oid
WHERE index_class.relkind = 'i'
  AND pg_am.amname = 'btree'
  AND index_class.relnamespace NOT IN ('pg_catalog'::regnamespace, 'pg_toast'::regnamespace)
  -- user_sessions keeps the seeded pages. The session-limit gate's generic plan for
  -- revokeOldestAuthenticatedSessions is a near tie between primary key probes and a walk of the
  -- (user_id, expires_at, id) index, and packing that index from 863 to 721 pages tips it (#8641).
  AND pg_index.indrelid NOT IN (SELECT relid FROM pg_partition_tree('user_sessions'))
  -- Smaller indexes barely change the archive size.
  AND pg_relation_size(index_class.oid) >= 1048576 \gset

SELECT current_setting('data_directory') || '/explain-deferred-index-files' AS files_path,
  current_setting('data_directory') || '/explain-rebuild-indexes.sql' AS rebuild_path \gset
\pset format unaligned
\pset tuples_only on

\o :files_path
SELECT pg_relation_filepath(index_oid)
FROM unnest(:'deferred'::oid[]) AS index_oid
ORDER BY index_oid;

\o :rebuild_path
SELECT format('REINDEX INDEX %s;', index_oid::regclass)
FROM unnest(:'deferred'::oid[]) AS index_oid
ORDER BY index_oid;
SELECT format(
    'SELECT pg_restore_relation_stats(''schemaname'', %L, ''relname'', %L, ''relpages'', %s::integer, ''reltuples'', %L::real, ''relallvisible'', %s::integer, ''relallfrozen'', %s::integer);',
    pg_namespace.nspname, table_class.relname, table_class.relpages, table_class.reltuples,
    table_class.relallvisible, table_class.relallfrozen)
FROM pg_class AS table_class
JOIN pg_namespace ON pg_namespace.oid = table_class.relnamespace
WHERE table_class.oid IN (
  SELECT indrelid FROM pg_index WHERE indexrelid = ANY(:'deferred'::oid[]))
ORDER BY table_class.oid;
SELECT 'CHECKPOINT;';
\o

/* backendLeakCheck */
-- State the backend test rules forbid a test to leave in the shared database, one row per kind.
-- Counts are zero on a clean shard. "Year 2200" and "ffffffff-ffff-7fff" are the sentinels that
-- acquireTestFutureDateWindow (backend/test-helpers/entities/future-date-window.mts) and the
-- unbounded-read boundary tests reserve; they sort after every real UUIDv7, so a leftover post
-- skews every unbounded growth read. Each kind is an index range or primary-key lookup, except
-- users, which scans the table once. posts_after_2200 and open_legal_holds are report-only in the
-- shard step (a warning, not a failure) until #7331 fixes the helpers and files that leave them
-- behind and makes both kinds fail.
SELECT 'posts_after_2200' AS kind, count(*)::int AS count
FROM posts
WHERE id >= '0699e991-a800-7000-8000-000000000000'
  AND id < 'ffffffff-ffff-7fff-0000-000000000000'
UNION ALL
SELECT 'posts_ffffffff_ffff_7fff', count(*)::int
FROM posts
WHERE id >= 'ffffffff-ffff-7fff-0000-000000000000'
  AND id <= 'ffffffff-ffff-7fff-ffff-ffffffffffff'
UNION ALL
SELECT 'zero_embedding_hash', count(*)::int
FROM gemini_embedding_2_embeddings
WHERE content_sha256 = decode(repeat('00', 32), 'hex')
UNION ALL
SELECT 'open_legal_holds', count(*)::int
FROM user_legal_preservation_holds
WHERE released_at IS NULL
UNION ALL
SELECT 'non_uuidv7_users', count(*)::int
FROM users
WHERE uuid_extract_version(id) IS DISTINCT FROM 7;

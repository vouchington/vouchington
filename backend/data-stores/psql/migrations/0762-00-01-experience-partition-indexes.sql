DO $$
DECLARE
  child record;
BEGIN
  -- Renaming the parent index or its column does not rename existing leaf indexes.
  FOR child IN
    SELECT parts.relid::regclass AS old_name,
      replace(c.relname, 'data_point_vertical', 'experience_template_key') AS new_name
    FROM unnest(ARRAY[
      'idx_posts__experience_template_key'::regclass,
      'idx_posts__experience_template_key__votes_score_sort__id'::regclass
    ]) AS parent(index_id)
    CROSS JOIN LATERAL pg_partition_tree(parent.index_id) AS parts
    JOIN pg_class AS c ON c.oid = parts.relid
    WHERE parts.level > 0 AND position('data_point_vertical' IN c.relname) > 0
    ORDER BY parts.relid
  LOOP
    EXECUTE format('ALTER INDEX %s RENAME TO %I', child.old_name, child.new_name);
  END LOOP;
END $$;

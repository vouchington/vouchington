export function expectedClassifierDefaultStatements(tables: readonly string[]) {
  return tables.map(table => ({
    text: `/* createClassifierResultRange:newDefault */ CREATE TABLE ${table}__default PARTITION OF ${table} DEFAULT`,
    values: [],
  }))
}

export function expectedClassifierSampleArms(tables: readonly string[]) {
  return tables
    .map(
      (table, index) => `SELECT '${table}'::text${index === 0 ? ' AS parent_table' : ''}, batch_id
      FROM (SELECT batch_id FROM ONLY ${table}__default ORDER BY batch_id LIMIT $1) AS sample`,
    )
    .join('\n      UNION ALL\n      ')
}

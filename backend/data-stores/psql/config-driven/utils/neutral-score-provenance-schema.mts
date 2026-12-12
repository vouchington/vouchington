export function neutralScoreProvenanceColumnSql(tracksNeutralScore: boolean | undefined): string {
  return tracksNeutralScore ? 'score_is_neutral BOOLEAN NOT NULL DEFAULT FALSE,' : ''
}

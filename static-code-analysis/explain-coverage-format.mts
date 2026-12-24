export interface UncoveredRead {
  name: string
  fileName: string
  line: number
  group: string
}

export type UnclassifiedStatement = UncoveredRead & { reason: string }

export interface CoverageReport {
  annotatedStatements: number
  reads: number
  coveredReads: number
  uncoveredReads: UncoveredRead[]
  ambiguousReads: UncoveredRead[]
  unclassifiedStatements: UnclassifiedStatement[]
}

function formatGroups(entries: readonly UncoveredRead[]): string[] {
  const groups = new Map<string, UncoveredRead[]>()
  for (const read of entries) {
    const group = groups.get(read.group) ?? []
    group.push(read)
    groups.set(read.group, group)
  }
  const lines: string[] = []
  for (const [group, reads] of [...groups].toSorted(
    ([leftName, left], [rightName, right]) =>
      right.length - left.length || leftName.localeCompare(rightName),
  )) {
    lines.push('', `${group} (${reads.length})`)
    for (const read of reads.toSorted(
      (left, right) =>
        left.name.localeCompare(right.name) ||
        left.fileName.localeCompare(right.fileName) ||
        left.line - right.line,
    )) {
      const reason = 'reason' in read ? ` — ${String(read.reason)}` : ''
      lines.push(`  ${read.name} — ${read.fileName}:${read.line}${reason}`)
    }
  }
  return lines
}

export function formatCoverageReport(report: CoverageReport): string {
  return [
    `Annotated statements: ${report.annotatedStatements}`,
    `Reads: ${report.reads}`,
    `Covered reads: ${report.coveredReads}`,
    `Uncovered reads: ${report.uncoveredReads.length}`,
    `Ambiguous reads: ${report.ambiguousReads.length}`,
    ...formatGroups(report.uncoveredReads),
    ...(report.ambiguousReads.length > 0
      ? [
          '',
          'Ambiguous captured names (review before adding a scenario)',
          ...formatGroups(report.ambiguousReads),
        ]
      : []),
    '',
    `Unclassified SQL executions: ${report.unclassifiedStatements.length}`,
    ...formatGroups(report.unclassifiedStatements),
  ].join('\n')
}

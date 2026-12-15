import type { Detail, HistoryItem } from '@/types/evals'

function percent(n: number) {
  return `${(n * 100).toFixed(1)}%`
}
function interval(i: { low: number; high: number }) {
  return `${percent(i.low)} – ${percent(i.high)}`
}

export function Results({ detail, run }: { detail: Detail; run: HistoryItem }) {
  const { score, versions, labels } = detail
  return (
    <section className='space-y-4'>
      <h3 className='text-lg font-semibold'>
        {score.pilot ? 'Pilot' : 'Full run'} · {score.verdict}
      </h3>
      <p>
        {score.targets
          .flatMap(t => (t.total ? [`${t.priority} · ${t.met}/${t.total} met`] : []))
          .join(' · ')}
      </p>
      {score.gap && (
        <p>
          First arm minus second · {percent(score.gap.difference)} across {score.gap.cases} cases
          (95% credible interval {interval(score.gap.credible95)})
        </p>
      )}
      {score.arms.map((arm, i) => (
        <div
          className='space-y-2 overflow-x-auto'
          key={arm.promptVersionId}
        >
          <h4 className='font-medium'>
            {run.arms.find(a => a.prompt_version_id === arm.promptVersionId)?.model} · Arm {i + 1} ·{' '}
            {versions[arm.promptVersionId]}
          </h4>
          {arm.rates &&
            Object.entries(arm.rates).map(([name, r]) => (
              <p key={name}>
                {name} · {r.passes}/{r.attempts} · {percent(r.rate)} (95% credible interval{' '}
                {interval(r.credible95)})
              </p>
            ))}
          <table className='w-full text-left'>
            <caption className='text-left text-muted-foreground'>
              Case results · 95% Wilson intervals
            </caption>
            <thead>
              <tr>
                <th>Case</th>
                <th>Priority</th>
                <th>Verdict</th>
                <th>Passed</th>
                <th>Rate and interval</th>
              </tr>
            </thead>
            <tbody>
              {arm.cases.map((c, index) => (
                <tr
                  className='border-t'
                  key={c.id}
                >
                  <td>
                    {index + 1} · {labels[c.id]}
                  </td>
                  <td>{c.priority}</td>
                  <td>{c.verdict ?? 'Comparison'}</td>
                  <td>
                    {c.passes}/{c.attempts}
                  </td>
                  <td>
                    {c.measurement
                      ? `${percent(c.measurement.rate)} (${interval(c.measurement.confidence95)})`
                      : c.outcomeDependent
                        ? 'Verdict only · early stopping'
                        : 'Incomplete'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </section>
  )
}

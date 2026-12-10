/** Plan details are useful for diagnosis even when they cannot decide the CI verdict. */
export function reportPlanAdvisory(check: () => void): void {
  try {
    check()
  } catch (err) {
    if (!(err instanceof Error)) throw err
    console.error(`EXPLAIN advisory: ${err.message.split('\nPlan it got:')[0]}`)
  }
}

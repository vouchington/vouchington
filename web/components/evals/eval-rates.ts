export function percent(n: number) {
  return `${(n * 100).toFixed(1)}%`
}
export function interval(i: { low: number; high: number }) {
  return `${percent(i.low)} – ${percent(i.high)}`
}

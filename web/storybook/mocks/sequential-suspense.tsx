import { SequentialBoundaries, type SequentialProps } from '../../components/sequential-boundaries'

/**
 * Storybook stand-in for the async server wrapper. The real export awaits the session, and React
 * cannot render that async component in the client runner. Stories keep the signed-in boundaries.
 */
export function SequentialSuspense(props: SequentialProps) {
  return <SequentialBoundaries {...props} />
}

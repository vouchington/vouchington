import type { CopyrightCasePurgeState } from '../../queues/psql/types.mts'

/** A phase boundary cannot carry an ancestor, object, or keyset cursor forward. */
export function enterCopyrightCasePurgePhase(
  data: CopyrightCasePurgeState,
  phase: CopyrightCasePurgeState['phase'],
): CopyrightCasePurgeState {
  return {
    ...data,
    phase,
    phaseIndex: 0,
    afterId: null,
    childFrames: undefined,
    evidenceOwner: undefined,
  }
}

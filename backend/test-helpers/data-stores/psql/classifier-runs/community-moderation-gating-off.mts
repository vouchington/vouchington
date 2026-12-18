import { onTestFinished } from 'vitest'
import { moderatorEvalsConfig } from '../../../../services/evals/moderator-evals-config.mts'
import { overrideDynamicConfigFieldsForTest } from '../../../dynamic-config.mts'

/** Slot gating defaults on; fixtures that exercise the pipeline without a slot turn it off. */
export async function turnOffCommunityClassifierGating() {
  await moderatorEvalsConfig.waitForInitialization()
  onTestFinished(overrideDynamicConfigFieldsForTest(moderatorEvalsConfig, { enabled: false }))
}

import { addGracefulShutdownDrainCallback } from '@data-stores/graceful-shutdown'
import { beginNativeAddonShutdown, waitForNativeAddonWorkToDrain } from '@jongleberry/vurst-runtime'
import { logger } from '@ts-shared/utils/logger'

type NativeAddonShutdownDependencies = {
  addGracefulShutdownDrainCallback: typeof addGracefulShutdownDrainCallback
  beginNativeAddonShutdown: typeof beginNativeAddonShutdown
  waitForNativeAddonWorkToDrain: typeof waitForNativeAddonWorkToDrain
}

const defaultNativeAddonShutdownDependencies = {
  addGracefulShutdownDrainCallback,
  beginNativeAddonShutdown,
  waitForNativeAddonWorkToDrain,
} satisfies NativeAddonShutdownDependencies

export function registerNativeAddonShutdown(
  dependencies: NativeAddonShutdownDependencies = defaultNativeAddonShutdownDependencies,
): void {
  dependencies.addGracefulShutdownDrainCallback(async () => {
    logger.info('Workers: draining native addon work...')
    dependencies.beginNativeAddonShutdown()
    await dependencies.waitForNativeAddonWorkToDrain()
    logger.info('Workers: native addon work drained.')
  })
}

import { ensureVouchaAwsEmulatorBinary } from './aws-emulator.mts'
import { ensureFakeGcsServerBinary } from './gcs-emulator-package.mts'

// Run with the real clock before a clock-shifted test run: Vitest global setup would otherwise
// download these over HTTPS under the shifted clock, where TLS rejects the certificate as expired.
await Promise.all([ensureFakeGcsServerBinary(), ensureVouchaAwsEmulatorBinary()])

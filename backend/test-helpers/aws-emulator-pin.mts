import type { AwsEmulatorPackagePin, DebArch } from '@vouchington/aws/testing'

/**
 * The AWS Emulator package every test run uses. AWS publishes versioned packages under
 * `LTS/` (listed in `LTS/versions.json`) and signs each with the SSM Publishing key
 * (fingerprint 98BC F336 A3BE 53B7 34E9 67C5 2E5B F49B D940 F624). A version bump verifies the
 * new `.deb.sig` files with that key, then records each package's SHA-256 in `sha256` and the
 * SHA-256 of the `opt/aws-emulator/bin/aws-emulator` binary extracted from each .deb in
 * `binarySha256`, keyed by the version it belongs to. The package checks only the .deb, and it
 * deletes the .deb after extracting, so the harness checks the extracted binary, cached or fresh,
 * against `binarySha256` before it is run.
 */
export const AWS_EMULATOR_PACKAGE_PIN = {
  version: '1.0.322',
  sha256: {
    amd64: 'ef3c75e5d4196bf2c0170b55b75b01e340e0ef497e636b700a1efe68d68a60d7',
    arm64: '8cfabb461ccfbfa75468393e8dfbf5216b07ef54fcf20584c11d02a9fc854b03',
  },
  binarySha256: {
    '1.0.322': {
      amd64: 'd22feccbf8fe522ea9c90ce4cb4e4c197f8dcfdd1c3e83e0420a9fd2e5dd7462',
      arm64: 'bedd18435fb5ad1b08931ca61edea2f855aa61a22757ea6ce0a4aa38385bec4a',
    },
  },
} as const satisfies AwsEmulatorPackagePin & {
  binarySha256: Record<string, Record<DebArch, string>>
}

type BinaryPin = {
  version: string
  binarySha256: Readonly<Record<string, Partial<Record<DebArch, string>>>>
}

/** The pinned digest of the extracted binary; a version bump without one fails here. */
export function pinnedBinarySha256(pin: BinaryPin, arch: DebArch): string {
  const digest = pin.binarySha256[pin.version]?.[arch]
  if (digest === undefined) {
    throw new Error(
      `AWS Emulator binary sha256 pin missing for version ${pin.version} (${arch}): add it to AWS_EMULATOR_PACKAGE_PIN.binarySha256`,
    )
  }
  return digest
}

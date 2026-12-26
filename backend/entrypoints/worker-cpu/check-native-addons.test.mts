import { describe, expect, it, vi } from 'vitest'

describe('CPU worker native smoke command', () => {
  it('processes one embedding through the native binding', async () => {
    using log = vi.spyOn(console, 'log')
    await import('./check-native-addons.mts')
    expect(log).toHaveBeenCalledWith('✓ vurst-ai processed one embedding')
  })
})

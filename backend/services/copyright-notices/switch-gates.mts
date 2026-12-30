import assert from 'http-assert'
import { isCopyrightEuRedressEnabled, isCopyrightTrustedFlaggerPriorityEnabled } from './config.mts'

/** Gated routes answer 404 while their switch is off. EU redress follow-through routes are not gated. */
export async function assertCopyrightEuRedressEnabled(): Promise<void> {
  assert(await isCopyrightEuRedressEnabled(), 404, 'Not found')
}

export async function assertCopyrightTrustedFlaggersEnabled(): Promise<void> {
  assert(await isCopyrightTrustedFlaggerPriorityEnabled(), 404, 'Not found')
}

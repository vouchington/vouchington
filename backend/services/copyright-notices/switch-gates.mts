import assert from 'http-assert'
import {
  isCopyrightEuRedressEnabled,
  isCopyrightStaydownMatchingEnabled,
  isCopyrightTrustedFlaggerPriorityEnabled,
} from './config.mts'

/** Each route of a switched-off copyright feature answers as if it did not exist. */
export async function assertCopyrightEuRedressEnabled(): Promise<void> {
  assert(await isCopyrightEuRedressEnabled(), 404, 'Not found')
}

export async function assertCopyrightTrustedFlaggersEnabled(): Promise<void> {
  assert(await isCopyrightTrustedFlaggerPriorityEnabled(), 404, 'Not found')
}

export async function assertCopyrightStaydownMatchingEnabled(): Promise<void> {
  assert(await isCopyrightStaydownMatchingEnabled(), 404, 'Not found')
}

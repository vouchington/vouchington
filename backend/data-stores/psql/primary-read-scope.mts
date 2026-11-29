import { AsyncLocalStorage } from 'node:async_hooks'

export const primaryReadScope = new AsyncLocalStorage<boolean>()

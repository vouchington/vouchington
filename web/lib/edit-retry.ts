import { ApiError } from '@vouchington/api-client'

// A failed response can hide a committed PATCH. Only the fields in that
// request lose their baseline. Other fields may have changed in another tab.
export class EditRetry {
  private id?: string
  private fields = new Set<string>()

  pending(id: string) {
    return this.id === id ? this.fields : undefined
  }

  async send<T>(id: string, patch: object, write: () => Promise<T>): Promise<T> {
    try {
      const result = await write()
      this.fields.clear()
      return result
    } catch (err) {
      if (!(err instanceof ApiError && err.status >= 400 && err.status < 500)) {
        if (this.id !== id) this.fields.clear()
        this.id = id
        for (const key of Object.keys(patch)) this.fields.add(key)
      }
      throw err
    }
  }
}

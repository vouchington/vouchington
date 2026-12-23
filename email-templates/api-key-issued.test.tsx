import { describe, expect, it } from 'vitest'
import ApiKeyIssuedEmail from './api-key-issued.tsx'

describe('API key issued email', () => {
  it.each(['en', 'es', 'fr', 'pt'])('tells created and rotated apart in %s', async uiLocale => {
    const created = await ApiKeyIssuedEmail.render({ event: 'created', uiLocale })
    const rotated = await ApiKeyIssuedEmail.render({ event: 'rotated', uiLocale })

    expect(created.subject).toBeTruthy()
    expect(rotated.subject).not.toBe(created.subject)
    expect(rotated.text).not.toBe(created.text)
    expect(created.html).toContain(`lang="${uiLocale}"`)
  })
})

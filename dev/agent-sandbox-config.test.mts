import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

function codexAllowPrefixes(source: string): string[] {
  return source.split('\n').flatMap(line => {
    if (!line.trim() || line.trim().startsWith('#')) return []
    const rule =
      /^\s*prefix_rule\(\s*pattern\s*=\s*(\[.*\])\s*,\s*decision\s*=\s*"([^"]+)"\s*\)\s*(?:#.*)?$/u.exec(
        line,
      )
    if (!rule) throw new Error(`Unparsed Codex rule: ${line}`)
    const pattern: unknown = JSON.parse(rule[1])
    if (
      !Array.isArray(pattern) ||
      !pattern.length ||
      !pattern.every(token => typeof token === 'string' && token.length > 0 && !/\s/u.test(token))
    ) {
      throw new Error(`Invalid Codex prefix: ${rule[1]}`)
    }
    return rule[2] === 'allow' ? [pattern.join(' ')] : []
  })
}

describe('Codex allow prefixes', () => {
  it('keeps broad commands and review-bypass families behind Codex approval', () => {
    const rules = readFileSync(new URL('../.codex/rules/default.rules', import.meta.url), 'utf8')
    const allowed = codexAllowPrefixes(rules)
    for (const command of ['git', 'gh', 'docker', 'rtk', 'npx', 'pnpm']) {
      expect(allowed).not.toContain(command)
    }
    expect(allowed.filter(prefix => prefix.split(' ')[0] === 'docker')).toEqual(['docker ps'])

    const families = [
      'git rebase',
      'git stash',
      'git cherry-pick',
      'gh run',
      'gh api',
      'gh workflow',
      'pnpm dlx',
      'pnpm --filter',
      'pnpm --dir',
    ]
    expect(
      allowed.filter(prefix =>
        families.some(
          family =>
            prefix === family || prefix.startsWith(`${family} `) || prefix.startsWith(`${family}=`),
        ),
      ),
    ).toEqual([])
  })
})

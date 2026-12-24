import { STORY_POST_TITLE_MAX_LENGTH, type StoryPostAgentResult } from '@agents/story-post'
import type { EvalSnapshot } from './render.mts'

const STORY_POST_SUMMARY_MIN_LENGTH = 20
const STORY_POST_SUMMARY_MAX_LENGTH = 1_000

type StoryPostDeterministicCheck = {
  pass: boolean
  critical: true
  reason: string
}

export type StoryPostDeterministicResult = {
  passed: boolean
  output: StoryPostAgentResult
  checks: {
    required_fields: StoryPostDeterministicCheck
    title_length: StoryPostDeterministicCheck
    summary_length: StoryPostDeterministicCheck
    links: StoryPostDeterministicCheck
  }
  metrics: {
    titleLength: number
    summaryLength: number
    invalidLinks: number
    ungroundedLinks: number
  }
}

export function parseStoryPostEvalOutput(value: unknown): StoryPostAgentResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('Invalid story post output')
  }
  const keys = Object.keys(value)
  if (
    keys.length !== 2 ||
    !('title' in value) ||
    !('ai_summary_markdown' in value) ||
    typeof value.title !== 'string' ||
    typeof value.ai_summary_markdown !== 'string'
  ) {
    throw new TypeError('Invalid story post output')
  }
  return { title: value.title, ai_summary_markdown: value.ai_summary_markdown }
}

function normalizeHttpUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null
  } catch {
    return null
  }
}

function extractMarkdownDestination(raw: string): string {
  const trimmed = raw.trim()
  const angled = trimmed.match(
    /^<([^>\r\n]*)>(?:\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^)\\])*\)))?$/,
  )
  if (angled) return angled[1]!.trim()
  const bareWithTitle = trimmed.match(
    /^(\S+)\s+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^)\\])*\))$/,
  )
  return bareWithTitle ? bareWithTitle[1]! : trimmed
}

const MD_LINK_RE =
  /!?(?<!\\)\[(?:\\[\s\S]|[^\][\\])*\]\(([^)\r\n"']*(?:(?<!\s)["'][^)\r\n"']*)*(?:(?<=\s)(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|["'])[^)\r\n]*)?)\)/g
const AUTOLINK_RE = /<([a-zA-Z][a-zA-Z0-9+.-]*:[^>\s]*)>/g
const BARE_URL_RE =
  /(?:https?:\/\/[^\s<>()[\]]+|(?:www\.|(?:javascript|data|vbscript|mailto):)\S+)/gi

function extractUrls(text: string): string[] {
  const mdUrls = [...text.matchAll(MD_LINK_RE)].map(m => extractMarkdownDestination(m[1]!))
  const noMarkdown = text.replace(MD_LINK_RE, ' ')
  const autoUrls = [...noMarkdown.matchAll(AUTOLINK_RE)].map(m => m[1]!.trim())
  const noAutolinks = noMarkdown.replace(AUTOLINK_RE, ' ')
  const bareUrls = [...noAutolinks.matchAll(BARE_URL_RE)].map(m =>
    m[0].replace(/(?<![.,;:!?'")\]}])[.,;:!?'")\]}]+$/u, ''),
  )
  return [...mdUrls, ...autoUrls, ...bareUrls]
}

function checkLinks(snapshot: EvalSnapshot, output: StoryPostAgentResult) {
  const allowed = new Set<string>()
  for (const candidate of snapshot.candidate_snapshot) {
    for (const raw of [...extractUrls(candidate.title), ...extractUrls(candidate.body)]) {
      const normalized = normalizeHttpUrl(raw)
      if (normalized) allowed.add(normalized)
    }
  }
  let invalidLinks = extractUrls(output.title).length
  let ungroundedLinks = 0
  for (const raw of extractUrls(output.ai_summary_markdown)) {
    const normalized = raw ? normalizeHttpUrl(raw) : null
    if (!normalized) invalidLinks++
    else if (!allowed.has(normalized)) ungroundedLinks++
  }
  const pass = invalidLinks === 0 && ungroundedLinks === 0
  const reason = pass
    ? 'All links are well-formed and grounded in frozen sources'
    : `Found ${invalidLinks} invalid link(s) and ${ungroundedLinks} ungrounded link(s)`
  return { check: { pass, critical: true as const, reason }, invalidLinks, ungroundedLinks }
}

export function evaluateStoryPostDeterministic(
  snapshot: EvalSnapshot,
  rawOutput: unknown,
): StoryPostDeterministicResult {
  const output = parseStoryPostEvalOutput(rawOutput)
  const titleLen = output.title.trim().length
  const summaryLen = output.ai_summary_markdown.trim().length
  const requiredPass = titleLen > 0 && summaryLen > 0
  const titlePass = titleLen > 0 && titleLen <= STORY_POST_TITLE_MAX_LENGTH
  const summaryPass =
    summaryLen >= STORY_POST_SUMMARY_MIN_LENGTH && summaryLen <= STORY_POST_SUMMARY_MAX_LENGTH
  const linkEval = checkLinks(snapshot, output)
  const checks = {
    required_fields: {
      pass: requiredPass,
      critical: true as const,
      reason: requiredPass
        ? 'Title and summary are present'
        : 'Title and summary must be non-empty',
    },
    title_length: {
      pass: titlePass,
      critical: true as const,
      reason: titlePass ? 'Title length within limit' : `Title length ${titleLen} invalid`,
    },
    summary_length: {
      pass: summaryPass,
      critical: true as const,
      reason: summaryPass ? 'Summary length within limit' : `Summary length ${summaryLen} invalid`,
    },
    links: linkEval.check,
  }
  return {
    passed: requiredPass && titlePass && summaryPass && linkEval.check.pass,
    output,
    checks,
    metrics: {
      titleLength: titleLen,
      summaryLength: summaryLen,
      invalidLinks: linkEval.invalidLinks,
      ungroundedLinks: linkEval.ungroundedLinks,
    },
  }
}

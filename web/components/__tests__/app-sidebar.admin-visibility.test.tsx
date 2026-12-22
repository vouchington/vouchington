import { screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  getSectionLabels,
  renderSidebar,
  setMockPathname,
} from '@/test-helpers/components/app-sidebar-fixtures'
import type { User } from '@/types/user'

describe('AppSidebar Admin section visibility', () => {
  beforeEach(() => {
    setMockPathname('/')
  })

  it('hides admin sections for unauthenticated users', () => {
    renderSidebar()
    expect(screen.queryByText('CMS')).toBeNull()
    expect(screen.queryByText('Engineering')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Evaluations' })).toBeNull()
    expect(screen.queryByText('Design')).toBeNull()
  })

  it('hides admin sections for authenticated non-admin users', () => {
    renderSidebar({ id: 'u1', roles: ['user'] } as User)
    expect(screen.queryByText('CMS')).toBeNull()
    expect(screen.queryByText('Engineering')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Evaluations' })).toBeNull()
    expect(screen.queryByText('Design')).toBeNull()
  })

  it.each(['administrator', 'moderator'])('links a %s to topic claims', role => {
    setMockPathname('/topics')
    renderSidebar({ id: 'u1', roles: [role] } as User)
    expect(screen.getByRole('link', { name: 'Topic Claims' })).toHaveAttribute(
      'href',
      '/admin/topic-claims',
    )
    expect(Boolean(screen.queryByRole('link', { name: 'Topic Aliases' }))).toBe(
      role === 'administrator',
    )
  })

  it('hides topic claims from config viewers without moderation access', () => {
    setMockPathname('/topics')
    renderSidebar({ id: 'u1', roles: ['developer'] } as User)
    expect(screen.queryByText('Topic Claims')).toBeNull()
  })

  it('shows Moderation intent for administrators on moderation routes', () => {
    setMockPathname('/reports')
    renderSidebar({ id: 'u1', roles: ['administrator'] } as User)
    expect(screen.getAllByText('Moderation').length).toBeGreaterThan(0)
    expect(screen.queryByText('Design')).toBeNull()
  })

  it.each(['administrator', 'moderator'])('shows the Copyright staff group to a %s', role => {
    setMockPathname('/copyright/review-queue')
    const { container } = renderSidebar({ id: 'u1', roles: [role] } as User)

    expect(getSectionLabels(container)).toContain('Copyright')
    expect(screen.getByRole('link', { name: /^Case Queue$/i })).toHaveAttribute(
      'href',
      '/copyright/review-queue',
    )
    expect(screen.getByRole('link', { name: /^Email Intake$/i })).toHaveAttribute(
      'href',
      '/copyright/email-review',
    )
  })

  it('keeps administrator moderation tools out of a moderator Copyright sidebar', () => {
    setMockPathname('/copyright/email-review')
    renderSidebar({ id: 'u1', roles: ['moderator'] } as User)

    expect(screen.getByRole('link', { name: /^Email Intake$/i })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^Review Queue$/i })).toHaveAttribute(
      'href',
      '/posts/review-queue',
    )
    expect(screen.queryByRole('link', { name: /^Mod Log$/i })).toBeNull()
    expect(screen.queryByRole('link', { name: /^Reports$/i })).toBeNull()
  })

  it('hides the Copyright staff group from members', () => {
    setMockPathname('/copyright/review-queue')
    const { container } = renderSidebar({ id: 'u1', roles: ['user'] } as User)

    expect(getSectionLabels(container)).not.toContain('Copyright')
    expect(screen.queryByRole('link', { name: /^Case Queue$/i })).toBeNull()
    expect(screen.queryByRole('link', { name: /^Email Intake$/i })).toBeNull()
  })

  it('shows membership administration under Settings for administrators', () => {
    setMockPathname('/memberships/grants')
    renderSidebar({ id: 'u1', roles: ['administrator'] } as User)
    expect(screen.getAllByText('Admin').length).toBeGreaterThan(0)
    expect(screen.queryByText('Design')).toBeNull()
  })

  it('shows Engineering intent for administrators on engineering routes', () => {
    setMockPathname('/admin/queues')
    renderSidebar({ id: 'u1', roles: ['administrator'] } as User)
    expect(screen.getByText('Operations')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Evaluations' })).toHaveAttribute(
      'href',
      '/admin/evals',
    )
    expect(screen.getByRole('link', { name: /Dynamic Config/i })).toBeInTheDocument()
    expect(screen.queryByText('Design')).toBeNull()
  })

  it.each(['moderator', 'developer', 'investor'])('shows only Dynamic Config to a %s', role => {
    setMockPathname('/admin/dynamic-config')
    renderSidebar({ id: 'u1', roles: [role] } as User)

    expect(screen.getByRole('link', { name: /Dynamic Config/i })).toHaveAttribute(
      'href',
      '/admin/dynamic-config',
    )
    expect(screen.queryByText('Operations')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Evaluations' })).toBeNull()
    expect(screen.queryByRole('link', { name: /^Queues$/i })).toBeNull()
    expect(screen.queryByRole('link', { name: /^PostgreSQL$/i })).toBeNull()
    expect(screen.queryByRole('link', { name: /^Valkey$/i })).toBeNull()
  })

  it('shows moderation admin links for administrators', () => {
    setMockPathname('/reports')
    renderSidebar({ id: 'u1', roles: ['administrator'] } as User)
    expect(screen.getByText('Review Queue')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Review Queue/i }).getAttribute('href')).toBe(
      '/posts/review-queue',
    )
    expect(screen.getByRole('link', { name: /Mod Log/i }).getAttribute('data-pw')).toBe(
      'sidebar-link-mod-log',
    )
  })

  it('shows membership administration for administrators', () => {
    setMockPathname('/memberships/grants')
    renderSidebar({ id: 'u1', roles: ['administrator'] } as User)
    expect(screen.getByText('Memberships')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Memberships/i }).getAttribute('href')).toBe(
      '/memberships/grants',
    )
  })

  it('shows Engineering admin links for administrators', () => {
    setMockPathname('/admin/queues')
    renderSidebar({ id: 'u1', roles: ['administrator'] } as User)
    expect(screen.getByText('Queues')).toBeInTheDocument()
    expect(screen.getByText('PostgreSQL')).toBeInTheDocument()
    expect(screen.getByText('Valkey')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Dynamic Config/i })).toBeInTheDocument()
    expect(screen.getByText('Operations')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Queues/i }).getAttribute('href')).toBe('/admin/queues')
    expect(screen.getByRole('link', { name: /PostgreSQL/i }).getAttribute('href')).toBe(
      '/admin/postgresql',
    )
    expect(screen.getByRole('link', { name: /Valkey/i }).getAttribute('href')).toBe('/admin/valkey')
    expect(screen.getByRole('link', { name: /Dynamic Config/i }).getAttribute('href')).toBe(
      '/admin/dynamic-config',
    )
  })

  it('shows Topics admin links (RSS Feed Categories) for administrators', () => {
    setMockPathname('/topics')
    renderSidebar({ id: 'u1', roles: ['administrator'] } as User)
    expect(screen.getByText('RSS Feed Categories')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /RSS Feed Categories/i }).getAttribute('href')).toBe(
      '/rss-feed-categories',
    )
  })

  it('shows Posts admin links for administrators', () => {
    setMockPathname('/posts')
    renderSidebar({ id: 'u1', roles: ['administrator'] } as User)
    expect(screen.getByText('Curated Asides')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Curated Asides/i }).getAttribute('href')).toBe(
      '/curated-asides/topics',
    )
  })

  it('shows Topics admin links for administrators', () => {
    setMockPathname('/topics')
    renderSidebar({ id: 'u1', roles: ['administrator'] } as User)
    expect(screen.getByText('Create Topic')).toBeInTheDocument()
    expect(screen.getByText('Topic Aliases')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /Create Topic/i }).getAttribute('href')).toBe(
      '/topics/create',
    )
    expect(screen.getByRole('link', { name: /Topic Aliases/i }).getAttribute('href')).toBe(
      '/topics/aliases',
    )
    expect(screen.getByRole('link', { name: /Topic Aliases/i }).getAttribute('data-pw')).toBe(
      'sidebar-nav-topic-aliases',
    )
  })

  it('shows URLs link in Web Search browse for authenticated users', () => {
    setMockPathname('/domains')
    renderSidebar({ id: 'u1', roles: ['user'] } as User)
    expect(screen.getByText('URLs')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /^URLs$/i }).getAttribute('href')).toBe('/urls')
  })

  it('URLs is active on url detail route', () => {
    setMockPathname('/url/123')
    renderSidebar({ id: 'u1', roles: ['administrator'] } as User)
    const link = screen.getByRole('link', { name: /^URLs$/i })
    expect(link.closest('[data-active]')?.getAttribute('data-active')).toBe('true')
  })

  it('Create Topic is active on /topics/create', () => {
    setMockPathname('/topics/create')
    renderSidebar({ id: 'u1', roles: ['administrator'] } as User)
    const link = screen.getByRole('link', { name: /Create Topic/i })
    expect(link.closest('[data-active]')?.getAttribute('data-active')).toBe('true')
  })

  it('Topic Aliases is active on /topics/aliases', () => {
    setMockPathname('/topics/aliases')
    renderSidebar({ id: 'u1', roles: ['administrator'] } as User)
    const link = screen.getByRole('link', { name: /Topic Aliases/i })
    expect(link.closest('[data-active]')?.getAttribute('data-active')).toBe('true')
  })

  it('Recommend New Topics is active on /topic-recommendations', () => {
    setMockPathname('/topic-recommendations')
    renderSidebar({ id: 'u1', roles: ['administrator'] } as User)
    const link = screen.getByRole('link', { name: /^Recommend New Topics$/i })
    expect(link.closest('[data-active]')?.getAttribute('data-active')).toBe('true')
  })

  it('RSS Feed Categories is active on /rss-feed-categories', () => {
    setMockPathname('/rss-feed-categories')
    renderSidebar({ id: 'u1', roles: ['administrator'] } as User)
    const link = screen.getByRole('link', { name: /RSS Feed Categories/i })
    expect(link.closest('[data-active]')?.getAttribute('data-active')).toBe('true')
  })

  it('Curated Asides is active on /curated-asides/topics', () => {
    setMockPathname('/curated-asides/topics')
    renderSidebar({ id: 'u1', roles: ['administrator'] } as User)
    const link = screen.getByRole('link', { name: /Curated Asides/i })
    expect(link.closest('[data-active]')?.getAttribute('data-active')).toBe('true')
  })
})

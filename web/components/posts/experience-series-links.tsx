import Link from 'next/link'
import { getCanonicalPostPath } from '@/lib/post-helpers'
import type { ExperienceSeriesMember } from '@voucha/types/entities/experience'
import { PostContentText } from './post-content-text'

export function ExperienceSeriesLinks({
  label,
  untitled,
  members,
  currentPostId,
}: {
  label: string
  untitled: string
  members: ExperienceSeriesMember[]
  currentPostId?: string
}) {
  if (members.length === 0 || members.every(member => member.id === currentPostId)) return null
  return (
    <section
      aria-label={label}
      className='space-y-1 text-sm'
    >
      <h2 className='font-medium'>{label}</h2>
      <ul className='space-y-1'>
        {members.map(member => (
          <li key={member.id}>
            {member.id === currentPostId ? (
              <PostContentText
                as='span'
                aria-current='true'
                content={{
                  text: member.title,
                  declared_language: member.declared_language,
                  lingua_rs_detected_language: member.lingua_rs_detected_language,
                }}
                fallback={untitled}
              />
            ) : (
              <PostContentText
                as={Link}
                className='underline underline-offset-2'
                href={getCanonicalPostPath({ ...member, post_type: 'experience' })}
                content={{
                  text: member.title,
                  declared_language: member.declared_language,
                  lingua_rs_detected_language: member.lingua_rs_detected_language,
                }}
                fallback={untitled}
              />
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

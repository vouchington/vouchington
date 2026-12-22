'use client'

import type { ReactNode } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useTranslations } from '@/lib/i18n/use-translations'
import { cn } from '@/lib/utils'
import { LANDING_PAGE_SLUG_MAX_LENGTH } from '@ts-shared/utils/landing-page-limits'
import { isAllowedSlug } from './slug'

interface FieldProps {
  id: string
  value: string
  onChange: (value: string) => void
  placeholder: string
}

export function TextInput({
  id,
  label,
  value,
  onChange,
  placeholder,
  maxLength,
  invalid,
  describedBy,
  children,
}: FieldProps & {
  label: string
  maxLength: number
  invalid?: boolean
  describedBy?: string
  children?: ReactNode
}) {
  return (
    <div className='space-y-1'>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        onChange={event => onChange(event.target.value)}
        placeholder={placeholder}
        maxLength={maxLength}
        aria-invalid={invalid}
        aria-describedby={describedBy}
      />
      {children}
    </div>
  )
}

export function SlugInput({ id, value, onChange, placeholder }: FieldProps) {
  const t = useTranslations()
  const invalid = !isAllowedSlug(value)
  const hintId = `${id}-hint`
  return (
    <TextInput
      id={id}
      label={t('extracted.landingPagesManager.pageForms.slug_d15387ec')}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      maxLength={LANDING_PAGE_SLUG_MAX_LENGTH}
      invalid={invalid}
      describedBy={hintId}
    >
      <p
        id={hintId}
        className={cn('text-xs', invalid ? 'text-destructive' : 'text-muted-foreground')}
      >
        {t('extracted.landingPagesManager.pageForms.slugCharacters_2fbff374')}
      </p>
    </TextInput>
  )
}

'use client'
import type { Dispatch, SetStateAction } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { CardEditForm } from './types'

export function CardDateInput({
  id,
  label,
  min,
  value,
  field,
  setEditForm,
}: {
  id: string
  label: string
  min?: string
  value: string
  field: keyof Pick<CardEditForm, 'opened_on' | 'closed_on' | 'received_sign_up_bonus_on'>
  setEditForm: Dispatch<SetStateAction<CardEditForm>>
}) {
  return (
    <div className='space-y-1'>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type='date'
        min={min}
        value={value}
        onChange={e => setEditForm(f => ({ ...f, [field]: e.target.value }))}
      />
    </div>
  )
}

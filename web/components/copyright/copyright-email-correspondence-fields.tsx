'use client'

import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import type {
  CopyrightEmailCorrespondenceKind,
  CopyrightEmailIntake,
} from '@/lib/api/client/copyright-email-intakes'
import type { CopyrightEmailCorrespondenceDraft } from './copyright-email-correspondence-model'

export function CopyrightEmailCorrespondenceFields({
  detail,
  disabled,
  draft,
  onChange,
}: {
  detail: CopyrightEmailIntake
  disabled?: boolean
  draft: CopyrightEmailCorrespondenceDraft
  onChange: (draft: CopyrightEmailCorrespondenceDraft) => void
}) {
  const targets = detail.linked_notice?.targets ?? []
  const set = <K extends keyof CopyrightEmailCorrespondenceDraft>(
    key: K,
    value: CopyrightEmailCorrespondenceDraft[K],
  ) => onChange({ ...draft, [key]: value })
  const needsTargets = draft.kind === 'appeal' || draft.kind === 'counter_notice'
  return (
    <fieldset
      className='min-w-0 space-y-3 rounded border p-4'
      disabled={disabled}
    >
      <legend className='-mx-1 px-1 font-medium'>Matched-email classification</legend>
      <div className='space-y-1'>
        <Label htmlFor='copyright-email-correspondence-classification'>Classification</Label>
        <Select
          disabled={disabled}
          value={draft.kind}
          onValueChange={value => set('kind', value as CopyrightEmailCorrespondenceKind)}
        >
          <SelectTrigger id='copyright-email-correspondence-classification'>
            <SelectValue placeholder='Select a classification' />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value='supplement'>Supplement</SelectItem>
            <SelectItem value='appeal'>Appeal</SelectItem>
            <SelectItem value='counter_notice'>Counter-notice</SelectItem>
            <SelectItem value='withdrawal'>Withdrawal</SelectItem>
            <SelectItem value='court_or_ccb_hold'>Court or CCB filing</SelectItem>
            <SelectItem value='complaint'>EU decision complaint</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {draft.kind === 'appeal' ? (
        <Textarea // ast-grep-ignore: web-textarea-form-needs-unsaved-guard -- CopyrightEmailReviewDetail holds the guard
          aria-label='Appeal reason'
          onChange={event => set('appeal_reason', event.target.value)}
          placeholder='Verified appeal reason'
          value={draft.appeal_reason}
        />
      ) : draft.kind === 'counter_notice' ? (
        <>
          <Input
            aria-label='Counter-notice name'
            onChange={event => set('name', event.target.value)}
            placeholder='Name'
            value={draft.name}
          />
          <Textarea // ast-grep-ignore: web-textarea-form-needs-unsaved-guard -- CopyrightEmailReviewDetail holds the guard
            aria-label='Counter-notice address'
            onChange={event => set('address', event.target.value)}
            placeholder='Address'
            value={draft.address}
          />
          <Input
            aria-label='Counter-notice telephone'
            onChange={event => set('telephone', event.target.value)}
            placeholder='Telephone'
            value={draft.telephone}
          />
          <Input
            aria-label='Counter-notice electronic signature'
            onChange={event => set('electronic_signature', event.target.value)}
            placeholder='Electronic signature'
            value={draft.electronic_signature}
          />
          <Declaration
            checked={draft.consent_to_federal_jurisdiction}
            disabled={disabled}
            id='email-correspondence-jurisdiction'
            label='Consent to federal jurisdiction'
            onChange={value => set('consent_to_federal_jurisdiction', value)}
          />
          <Declaration
            checked={draft.consent_to_service_of_process}
            disabled={disabled}
            id='email-correspondence-service'
            label='Consent to service of process'
            onChange={value => set('consent_to_service_of_process', value)}
          />
          <Declaration
            checked={draft.good_faith_misidentification_under_penalty_of_perjury}
            disabled={disabled}
            id='email-correspondence-perjury'
            label='Good-faith misidentification statement under penalty of perjury'
            onChange={value => set('good_faith_misidentification_under_penalty_of_perjury', value)}
          />
        </>
      ) : (
        <Textarea // ast-grep-ignore: web-textarea-form-needs-unsaved-guard -- CopyrightEmailReviewDetail holds the guard
          aria-label='Correspondence summary'
          onChange={event => set('submission_summary', event.target.value)}
          placeholder='Verified summary of the matched email'
          value={draft.submission_summary}
        />
      )}
      {needsTargets && (
        <div className='space-y-1'>
          <p className='text-sm font-medium'>Affected case targets</p>
          {targets.map(target => (
            <Label
              className='flex items-center gap-2'
              key={target.id}
            >
              <Checkbox
                checked={draft.target_ids.includes(target.id)}
                disabled={disabled}
                onCheckedChange={checked =>
                  set(
                    'target_ids',
                    checked === true
                      ? [...draft.target_ids, target.id]
                      : draft.target_ids.filter(id => id !== target.id),
                  )
                }
              />
              {target.placement_key}
            </Label>
          ))}
        </div>
      )}
      {draft.kind === 'withdrawal' && (
        <p className='text-sm text-muted-foreground'>
          A withdrawal is retained as evidence and does not automatically restore material. Staff
          must record any separate restriction decision on the case.
        </p>
      )}
    </fieldset>
  )
}

function Declaration({
  checked,
  disabled,
  id,
  label,
  onChange,
}: {
  checked: boolean
  disabled?: boolean
  id: string
  label: string
  onChange: (value: boolean) => void
}) {
  return (
    <Label
      className='flex items-center gap-2'
      htmlFor={id}
    >
      <Checkbox
        checked={checked}
        disabled={disabled}
        id={id}
        onCheckedChange={value => onChange(value === true)}
      />
      {label}
    </Label>
  )
}

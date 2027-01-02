import type { Dispatch, SetStateAction } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  addCopyrightEmailApprovalTarget,
  MAX_EMAIL_APPROVAL_TARGETS,
  type CopyrightEmailApprovalDraft,
} from './copyright-email-approval-model'
import { CopyrightEmailApprovalTargetFields } from './copyright-email-approval-target-fields'

export function CopyrightEmailApprovalFields({
  disabled,
  draft,
  onChange,
}: {
  disabled?: boolean
  draft: CopyrightEmailApprovalDraft
  onChange: Dispatch<SetStateAction<CopyrightEmailApprovalDraft>>
}) {
  const set = <K extends keyof CopyrightEmailApprovalDraft>(
    key: K,
    value: CopyrightEmailApprovalDraft[K],
  ) => onChange({ ...draft, [key]: value })
  return (
    <fieldset
      className='min-w-0 space-y-3 rounded border p-4'
      disabled={disabled}
    >
      <legend className='-mx-1 px-1 font-medium'>Verified statutory notice fields</legend>
      <Input
        aria-label='Claimant name'
        onChange={event => set('claimant_display_name', event.target.value)}
        placeholder='Claimant name'
        value={draft.claimant_display_name}
      />
      <Textarea // ast-grep-ignore: web-textarea-form-needs-unsaved-guard -- CopyrightEmailReviewDetail holds the guard
        aria-label='Claimant contact information'
        onChange={event => set('claimant_contact', event.target.value)}
        placeholder='Claimant contact information'
        value={draft.claimant_contact}
      />
      <Input
        aria-label='Claimant email'
        onChange={event => set('claimant_email', event.target.value)}
        placeholder='Claimant email'
        type='email'
        value={draft.claimant_email}
      />
      <Textarea // ast-grep-ignore: web-textarea-form-needs-unsaved-guard -- CopyrightEmailReviewDetail holds the guard
        aria-label='Copyrighted work description'
        onChange={event => set('work_description', event.target.value)}
        placeholder='Copyrighted work description'
        value={draft.work_description}
      />
      <Input
        aria-label='Electronic signature'
        onChange={event => set('electronic_signature', event.target.value)}
        placeholder='Electronic signature'
        value={draft.electronic_signature}
      />
      <CopyrightEmailApprovalTargetFields
        disabled={disabled}
        draft={draft}
        onChange={onChange}
      />
      <Button
        data-pw='copyright-email-approval-add-hosted-image'
        disabled={disabled || draft.targets.length >= MAX_EMAIL_APPROVAL_TARGETS}
        onClick={() => onChange(addCopyrightEmailApprovalTarget(draft))}
        type='button'
        variant='outline'
      >
        Add hosted image
      </Button>
      <div className='flex items-start gap-2 text-sm'>
        <Checkbox
          id='copyright-email-good-faith'
          checked={draft.has_good_faith_belief}
          disabled={disabled}
          onCheckedChange={checked => set('has_good_faith_belief', checked === true)}
        />
        <Label htmlFor='copyright-email-good-faith'>
          The email states a good-faith belief that the complained-of use is unauthorized.
        </Label>
      </div>
      <div className='flex items-start gap-2 text-sm'>
        <Checkbox
          id='copyright-email-authority'
          checked={draft.has_accuracy_authority_under_penalty_of_perjury}
          disabled={disabled}
          onCheckedChange={checked =>
            set('has_accuracy_authority_under_penalty_of_perjury', checked === true)
          }
        />
        <Label htmlFor='copyright-email-authority'>
          The email states that the notice is accurate and, under penalty of perjury, the sender is
          authorized to act.
        </Label>
      </div>
    </fieldset>
  )
}

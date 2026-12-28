import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
// ast-grep-ignore: web-textarea-form-needs-unsaved-guard -- each form that imports LabeledTextarea is checked by this rule
import { Textarea } from '@/components/ui/textarea'

export function DeclarationCheckbox({
  id,
  children,
  ...checkbox
}: React.ComponentProps<typeof Checkbox> & { id: string; children: React.ReactNode }) {
  return (
    <div className='flex items-start gap-2'>
      <Checkbox
        id={id}
        className='mt-0.5'
        {...checkbox}
      />
      <Label
        htmlFor={id}
        className='leading-snug'
      >
        {children}
      </Label>
    </div>
  )
}

export function LabeledInput(props: React.ComponentProps<typeof Input> & { label: string }) {
  const { label, id, ...input } = props
  return (
    <div className='space-y-1'>
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        {...input}
      />
    </div>
  )
}

export function LabeledTextarea(props: React.ComponentProps<typeof Textarea> & { label: string }) {
  const { label, id, ...input } = props
  return (
    <div className='space-y-1'>
      <Label htmlFor={id}>{label}</Label>
      <Textarea
        id={id}
        {...input}
      />
    </div>
  )
}

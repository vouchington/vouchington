'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  topicIdFields,
  typesWithAttributes,
  type TopicIdField,
  type TypeAttributeNames,
  type TypeAttributes,
  type SavedAttributes,
} from './topic-edit-model'
import { AttributeFields } from './type-attributes-section-fields'
import { useTranslations } from '@/lib/i18n/use-translations'
import { useUiLocale } from '@/lib/i18n/ui-locale-context'
import { parseMajorUnitMoneyDraft } from '@/lib/money'
import { isCurrencyCode } from '@ts-shared/money'

type IdOverrides = Partial<Record<TopicIdField, string>>

function resolveId(
  field: TopicIdField,
  overrides: IdOverrides,
  typeAttributes: TypeAttributes | null,
): string | null {
  if (field in overrides) return overrides[field] ?? null
  return typeAttributes?.[field] ?? null
}

export function TypeAttributesSection({
  topicId,
  ...props
}: {
  topicId: string
  currentTopicType?: string | null
  onTypeAttrSubmit: (data: TypeAttributes) => Promise<SavedAttributes | undefined> | void
  typeAttributes: TypeAttributes | null
  typeAttributeNames: TypeAttributeNames
  typeAttrSaving: boolean
}) {
  return (
    <TypeAttributesSectionForTopic
      key={JSON.stringify([topicId, props.currentTopicType])}
      {...props}
    />
  )
}

function TypeAttributesSectionForTopic({
  currentTopicType,
  onTypeAttrSubmit,
  typeAttributes: initialAttributes,
  typeAttributeNames: initialNames,
  typeAttrSaving,
}: {
  currentTopicType?: string | null
  onTypeAttrSubmit: (data: TypeAttributes) => Promise<SavedAttributes | undefined> | void
  typeAttributes: TypeAttributes | null
  typeAttributeNames: TypeAttributeNames
  typeAttrSaving: boolean
}) {
  const t = useTranslations()
  const uiLocale = useUiLocale()
  const [saved, setSaved] = useState({
    typeAttributes: initialAttributes,
    typeAttributeNames: initialNames,
    revision: 0,
  })
  const { typeAttributes, typeAttributeNames, revision } = saved
  const [overrides, setOverrides] = useState<IdOverrides>({})
  const [annualFeeError, setAnnualFeeError] = useState<string | null>(null)

  if (!currentTopicType || !typesWithAttributes.has(currentTopicType)) return null

  const getValue = (field: TopicIdField): string | null =>
    resolveId(field, overrides, typeAttributes)

  const setId = (field: TopicIdField) => (id: string) => {
    setOverrides(prev => ({ ...prev, [field]: id }))
  }

  const handleFormSubmit = async (e: React.SubmitEvent<HTMLFormElement>) => {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    const data: TypeAttributes = {}
    const order = formData.get('order_index')
    if (order !== null && order !== '' && Number(order) !== typeAttributes?.order_index) {
      data.order_index = Number(order)
    }
    const annualFeeAmount = formData.get('annual_fee_amount')
    const annualFeeCurrency = formData.get('annual_fee_currency')
    if (typeof annualFeeAmount === 'string' && annualFeeAmount && annualFeeCurrency) {
      if (typeof annualFeeCurrency !== 'string' || !isCurrencyCode(annualFeeCurrency)) {
        setAnnualFeeError(
          t('extracted.my.spendingCategoriesManager.pleaseEnterAValidAmount_010f1dd6'),
        )
        return
      }
      const parsedAnnualFee = parseMajorUnitMoneyDraft(annualFeeAmount, annualFeeCurrency, uiLocale)
      if (!parsedAnnualFee.accepted || parsedAnnualFee.money === null) {
        setAnnualFeeError(
          t('extracted.my.spendingCategoriesManager.pleaseEnterAValidAmount_010f1dd6'),
        )
        return
      }
      const fee = parsedAnnualFee.money
      if (
        fee.amount !== typeAttributes?.annual_fee?.amount ||
        fee.currency !== typeAttributes.annual_fee.currency
      ) {
        data.annual_fee = fee
      }
    } else if (annualFeeAmount === '' && typeAttributes?.annual_fee) {
      data.annual_fee = null
    }
    setAnnualFeeError(null)
    for (const field of topicIdFields) {
      const value = getValue(field) || null
      if (value !== (typeAttributes?.[field] ?? null)) data[field] = value
    }
    const result = await onTypeAttrSubmit(data)
    if (!result) return
    if (result.programsOnly) {
      // The topic PATCH succeeded but the subtype failed. Keep its draft for retry.
      const { rewards_program_id, referral_program_id, ...remaining } = overrides
      // Changing an autocomplete's seed label resets the text of its unsaved selection.
      const names = { ...result.typeAttributeNames }
      for (const field of topicIdFields) {
        if (field in remaining) names[field] = typeAttributeNames[field]
      }
      setOverrides(remaining)
      setSaved({ ...result, typeAttributeNames: names, revision })
      return
    }
    setSaved({ ...result, revision: revision + 1 })
    setOverrides({})
  }

  return (
    <section className='bg-card p-4 shadow-sm dark:shadow-none sm:rounded-lg'>
      <h2 className='mb-4 text-xl font-semibold text-foreground'>
        {t('extracted.settings.typeAttributesSection.typeAttributes_997d6d7e')}
      </h2>
      <form
        onSubmit={handleFormSubmit}
        className='space-y-4'
      >
        <AttributeFields
          key={revision}
          currentTopicType={currentTopicType}
          typeAttributes={typeAttributes}
          getValue={getValue}
          names={typeAttributeNames}
          setId={setId}
          disabled={typeAttrSaving}
          annualFeeError={annualFeeError}
          onAnnualFeeChange={() => setAnnualFeeError(null)}
        />
        <Button
          data-pw='type-attributes-section-submit'
          type='submit'
          loading={typeAttrSaving}
          disabled={typeAttrSaving}
        >
          {typeAttrSaving ? 'Saving...' : 'Save Type Attributes'}
        </Button>
      </form>
    </section>
  )
}

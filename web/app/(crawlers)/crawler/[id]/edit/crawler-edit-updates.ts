import { changedFields } from '@/lib/changed-fields'
import { getFormText } from '@/lib/form-data'

export function buildCrawlerUpdates(
  formData: FormData,
  crawlerType: string,
  saved: Partial<ReturnType<typeof crawlerFields>>,
) {
  return changedFields(saved, crawlerFields(formData, crawlerType))
}

function crawlerFields(formData: FormData, crawlerType: string) {
  return {
    description: getFormText(formData, 'description'),
    crawler_type: crawlerType,
    priority: Number(formData.get('priority')),
    css_selectors_to_remove: formLines(formData, 'css_selectors_to_remove'),
    link_text_content_to_remove: formLines(formData, 'link_text_content_to_remove'),
    link_hrefs_to_remove: formLines(formData, 'link_hrefs_to_remove'),
  }
}

function formLines(formData: FormData, name: string) {
  return getFormText(formData, name)
    ?.split('\n')
    .filter((line: string) => line.trim())
}

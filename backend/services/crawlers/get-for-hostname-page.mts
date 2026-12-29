import { getCrawlersForHostname } from './get.mts'

// The crawler list read selects no actors, so the hostname page leaves out the fields for them.
export async function getCrawlersForHostnamePage(hostnameId: string) {
  const crawlers = await getCrawlersForHostname(hostnameId)
  return crawlers.map(
    ({ created_by: _createdBy, updated_by: _updatedBy, deleted_by: _deletedBy, ...crawler }) =>
      crawler,
  )
}

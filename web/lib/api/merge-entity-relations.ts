import { pageHasContinuation } from '@vouchington/api-client'
import type { EntityRelationsResponse } from './entity-relations'

export function mergeEntityRelationPages(
  pages: EntityRelationsResponse[],
): EntityRelationsResponse {
  const first = pages[0]!
  const last = pages.at(-1)!
  return {
    ...first,
    results: pages.flatMap(page => page.results),
    page_info: last.page_info,
    entity_relations: Object.assign({}, ...pages.map(page => page.entity_relations)),
    entity_relation_elections: Object.assign(
      {},
      ...pages.map(page => page.entity_relation_elections ?? {}),
    ),
    election_votes: Object.assign({}, ...pages.map(page => page.election_votes ?? {})),
  }
}

/** Only ship pagination state when this section has another page. */
export function projectTopicTagPreview(response: EntityRelationsResponse) {
  const { results, page_info, entity_relations, election_votes } = response
  if (pageHasContinuation(page_info)) {
    return {
      relations: [],
      continuingPage: { results, page_info, entity_relations, election_votes },
    }
  }
  const relations = results.flatMap(result => {
    const relation = entity_relations[result.id]
    return relation ? [relation] : []
  })
  return { relations, electionVotes: election_votes }
}

import { allowUnannotatedQuery } from '@vouchington/postgres'
import { write } from '../../backend/data-stores/psql/clients.mts'
import { setTopicHostnameLink } from '../../backend/services/topics/hostname-link.mts'

export async function linkTopicHostname(
  topicId: string,
  hostname: string,
  votes = { up: 0, down: 0 },
): Promise<string> {
  // The first election read can cache these totals as soon as the hostname is linked.
  const result = await write(
    allowUnannotatedQuery(`INSERT INTO url_hostnames (
       hostname, votes_count_up, votes_count_down, votes_score_up, votes_score_down
     ) VALUES ($1, $2::int, $3::int, $2::int, $3::int)
     RETURNING id`),
    [hostname, votes.up, votes.down],
  )
  const hostnameId = result.rows[0].id as string

  await setTopicHostnameLink(topicId, hostnameId)

  return hostnameId
}

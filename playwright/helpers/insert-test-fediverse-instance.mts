import { allowUnannotatedQuery } from '@vouchington/postgres'
import { write } from '../../backend/data-stores/psql/clients.mts'
import { linkTopicHostname } from './link-topic-hostname.mts'

interface TestFediverseInstanceMetadata {
  software: string
  protocol: string
  version: string
  totalUsers: number
  monthlyActiveUsers: number
  openRegistrations: boolean
}

export async function insertTestFediverseInstanceMetadata(
  topicId: string,
  hostname: string,
  metadata: TestFediverseInstanceMetadata,
): Promise<void> {
  await linkTopicHostname(topicId, hostname, { up: 12, down: 2 })
  await write(
    allowUnannotatedQuery(`INSERT INTO fediverse_instance_topics (
       topic_id,
       software,
       protocol,
       nodeinfo_software_version,
       total_users,
       monthly_active_users,
       is_open_for_registrations
     ) VALUES ($1, $2, $3, $4, $5, $6, $7)`),
    [
      topicId,
      metadata.software,
      metadata.protocol,
      metadata.version,
      metadata.totalUsers,
      metadata.monthlyActiveUsers,
      metadata.openRegistrations,
    ],
  )
}

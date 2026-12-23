import { read } from '@data-stores/psql'
import sql from 'sql-template-strings'
import type { NodeInfoDocument } from '@services/fediverse-search/adapters/instance-classification'
import type { FediverseIntegrationStatus } from './integration-status.mts'

export type FediverseInstanceAttributes = {
  software: string | null
  protocol: string | null
  nodeinfo_software_version: string | null
  total_users: number | null
  monthly_active_users: number | null
  is_open_for_registrations: boolean | null
  nodeinfo_raw: NodeInfoDocument | null
  integration_status: FediverseIntegrationStatus
}

export async function getFediverseInstanceAttributes(
  topicId: string,
): Promise<FediverseInstanceAttributes | null> {
  const { rows } = await read<FediverseInstanceAttributes>(sql`/* getFediverseInstanceAttributes */
    SELECT
      software,
      protocol,
      nodeinfo_software_version,
      total_users,
      monthly_active_users,
      is_open_for_registrations,
      nodeinfo_raw,
      integration_status
    FROM fediverse_instance_topics
    WHERE topic_id = ${topicId}
    LIMIT 1
  `)
  return rows[0] ?? null
}

import { write } from '@data-stores/psql'
import sql from 'sql-template-strings'

export async function updateUrlHostnameBlocked(
  hostnameId: string,
  is_blocked: boolean,
): Promise<void> {
  if (is_blocked) {
    // Insert a block history row; the trigger keeps url_hostnames.is_blocked in sync.
    await write(sql`/* updateUrlHostnameBlocked:block */
      INSERT INTO url_hostname_blocks (url_hostname_id, blocked_source)
      VALUES (${hostnameId}, 'admin')
    `)
  } else {
    // Lift all active blocks; the trigger keeps url_hostnames.is_blocked in sync.
    await write(sql`/* updateUrlHostnameBlocked:unblock */
      UPDATE url_hostname_blocks
      SET lifted_at = CURRENT_TIMESTAMP
      WHERE url_hostname_id = ${hostnameId}
        AND lifted_at IS NULL
    `)
  }
}

export async function setHostnameAsValidForCrawlSearch(hostnameId: string): Promise<void> {
  // Lift any active blocks (trigger keeps url_hostnames.is_blocked in sync).
  await write(sql`/* setHostnameAsValidForCrawlSearch:unblock */
    UPDATE url_hostname_blocks
    SET lifted_at = CURRENT_TIMESTAMP
    WHERE url_hostname_id = ${hostnameId}
      AND lifted_at IS NULL
  `)
  await write(sql`/* setHostnameAsValidForCrawlSearch:is_crawlable */
    UPDATE url_hostnames
    SET is_crawlable = true
    WHERE id = ${hostnameId}
  `)
}

export async function updateUrlHostnameCrawlable(
  hostnameId: string,
  is_crawlable: boolean,
): Promise<void> {
  await write(
    sql`/* updateUrlHostnameCrawlable */ UPDATE url_hostnames SET is_crawlable = ${is_crawlable} WHERE id = ${hostnameId}`,
  )
}

export async function updateUrlHostnameUnreliableStatusCodes(
  hostnameId: string,
  statusCodes: number[] | null,
): Promise<void> {
  await write(sql`/* updateUrlHostnameUnreliableStatusCodes */
    UPDATE url_hostnames
    SET unreliable_status_codes = ${statusCodes}
    WHERE id = ${hostnameId}
  `)
}

export async function insertUrlHostname(
  hostname: string,
  options: {
    is_emailable?: boolean | null
    is_blocked?: boolean
    is_crawlable?: boolean
  } = {},
): Promise<void> {
  await write(sql`/* insertUrlHostname */
    INSERT INTO url_hostnames (hostname, publicly_introduced_at, is_emailable, is_crawlable)
    VALUES (${hostname}, CURRENT_TIMESTAMP, ${options.is_emailable === undefined ? null : options.is_emailable}, ${options.is_crawlable ?? true})`)
}

export async function insertTestUrlHostname(options: {
  hostname: string
  id?: string
  is_emailable?: boolean | null
  is_blocked?: boolean
  is_crawlable?: boolean
}): Promise<string> {
  const result = options.id
    ? await write(sql`/* insertTestUrlHostname:explicitId */ INSERT INTO url_hostnames (id, hostname, is_crawlable, is_emailable)
        VALUES (${options.id}, ${options.hostname}, ${options.is_crawlable ?? false}, ${options.is_emailable === undefined ? null : options.is_emailable}) RETURNING id`)
    : await write(sql`/* insertTestUrlHostname */
        INSERT INTO url_hostnames (hostname, publicly_introduced_at, is_emailable, is_crawlable)
        VALUES (${options.hostname}, CURRENT_TIMESTAMP, ${options.is_emailable === undefined ? null : options.is_emailable}, ${options.is_crawlable ?? true})
        RETURNING id`)
  const hostnameId = result.rows[0].id as string
  // If is_blocked is requested, insert a history row so getTestHostnameRow returns consistent results.
  if (options.is_blocked === true) {
    await write(sql`/* insertTestUrlHostname:block */
      INSERT INTO url_hostname_blocks (url_hostname_id, blocked_source)
      VALUES (${hostnameId}, 'admin')
    `)
  }
  return hostnameId
}

export async function setTestHostnameRequestsPerSecondLimit(
  hostnameId: string,
  limit: number,
): Promise<void> {
  await write(sql`/* setTestHostnameRequestsPerSecondLimit */
    UPDATE url_hostnames SET requests_per_second_limit = ${limit} WHERE id = ${hostnameId}
  `)
}

import { getPaginationLimits } from '@services/pagination'
import { write } from '@data-stores/psql'
import { caches } from '@services/entity-cache/caches'
import {
  decodeCursor,
  encodeCursor,
  isNameCursor,
  parseBoundedIntegerLimit,
} from '@modules/pagination'
import { isCurrencyCode, type Currency } from '@ts-shared/money'
import type { PageInfo } from '@voucha/types/pagination'
import createHttpError from 'http-errors'
import sql from 'sql-template-strings'

export type CurrencyPage = {
  results: Currency[]
  page_info: PageInfo
}

// Only migrations write currencies, so every page is cut from one cached copy of the small table.
const readCurrencies = caches.currencies.cacheGetByAny(async (_key: string) => {
  const { rows } = await write<Currency>(sql`/* listCurrencies */
    SELECT code, minor_unit_exponent
    FROM currencies
    ORDER BY code ASC
  `)
  return rows
})

export async function listCurrencies(
  options: {
    limit?: number
    after?: string
  } = {},
): Promise<CurrencyPage> {
  const limit = parseBoundedIntegerLimit(options.limit, { min: 1, ...getPaginationLimits(25, 25) })
  let cursorCode: string | null = null
  if (options.after) {
    const cursor = decodeCursor(options.after)
    if (!isNameCursor(cursor) || cursor.id !== cursor.name || !isCurrencyCode(cursor.name)) {
      throw createHttpError(400, 'Invalid currency cursor')
    }
    cursorCode = cursor.name
  }
  const all = (await readCurrencies('all'))!
  // The enum's label order is alphabetical, so a string comparison matches the column's order.
  const rows = cursorCode ? all.filter(currency => currency.code > cursorCode) : all
  const hasNextPage = rows.length > limit
  const results = rows.slice(0, limit)
  return {
    results,
    page_info: {
      has_next_page: hasNextPage,
      start_cursor:
        results.length > 0 ? encodeCursor({ name: results[0]!.code, id: results[0]!.code }) : null,
      end_cursor:
        hasNextPage && results.length > 0
          ? encodeCursor({
              name: results.at(-1)!.code,
              id: results.at(-1)!.code,
            })
          : null,
    },
  }
}

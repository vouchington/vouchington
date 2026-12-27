import { isForeignKeyViolation } from '@vouchington/postgres'
import { beginTransaction, write } from '@data-stores/psql'
import sql from 'sql-template-strings'
import assert from 'http-assert'
import { assertReplayedTopic } from '../idempotent-add.mts'

type IndividualCardCreationRow = {
  card_id: string | null
  individual_id: string | null
  topic_exists: boolean
}

export async function createIndividualCardRow(
  userId: string,
  cardId: string,
  idempotencyKey: string | null,
): Promise<IndividualCardCreationRow> {
  let rows: IndividualCardCreationRow[]
  try {
    await using query = await beginTransaction()
    // no-mistakes-disable-next-line postgres-conflict-ordering: The source joins one individual to one topic, so this inserts at most one row and has no order to keep.
    ;({ rows } = await write<IndividualCardCreationRow>(
      sql`/* createIndividualCard */
      WITH valid_topic AS MATERIALIZED (
        SELECT id
        FROM topics
        WHERE id = ${cardId}
          AND topic_type = 'card'
          AND deleted_at IS NULL
          AND merged_into_topic_id IS NULL
        LIMIT 1
      ),
      user_individual AS MATERIALIZED (
        SELECT id, individual_id
        FROM users
        WHERE id = ${userId}
        LIMIT 1
      ),
      new_individual AS (
        INSERT INTO individuals (id)
        SELECT uuidv7()
        WHERE EXISTS (SELECT 1 FROM valid_topic)
          AND EXISTS (SELECT 1 FROM user_individual WHERE individual_id IS NULL)
        RETURNING id
      ),
      updated_user AS (
        UPDATE users
        SET individual_id = new_individual.id
        FROM new_individual
        WHERE users.id = ${userId}
        RETURNING new_individual.id
      ),
      individual AS MATERIALIZED (
        SELECT individual_id AS id
        FROM user_individual
        WHERE individual_id IS NOT NULL
        UNION ALL
        SELECT id FROM updated_user
      ),
      inserted_card AS (
        INSERT INTO individual_cards (individual_id, card_topic_id, idempotency_key)
        SELECT individual.id, valid_topic.id, ${idempotencyKey}::uuid
        FROM individual
        CROSS JOIN valid_topic
        ON CONFLICT (individual_id, idempotency_key)
          WHERE idempotency_key IS NOT NULL DO NOTHING
        RETURNING id
      )
      SELECT
        (SELECT id FROM inserted_card LIMIT 1) AS card_id,
        (SELECT id FROM individual LIMIT 1) AS individual_id,
        EXISTS (SELECT 1 FROM valid_topic) AS topic_exists
    `,
      { query },
    ))
    await query.commit()
  } catch (err) {
    if (isForeignKeyViolation(err, 'individual_cards_card_topic_id_fkey')) {
      assert(false, 404, 'Topic not found')
    }
    if (isForeignKeyViolation(err)) assert(false, 422, 'Invalid card_topic_id')
    throw err
  }
  const row = rows[0]!
  if (row.card_id || !row.individual_id || !row.topic_exists || idempotencyKey === null) return row

  // Primary: a lagging replica would miss the card this key already stored.
  const { rows: addedRows } = await write<{ id: string; card_topic_id: string }>(
    sql`/* createIndividualCard:replay */
    SELECT id, card_topic_id FROM individual_cards
    WHERE individual_id = ${row.individual_id} AND idempotency_key = ${idempotencyKey}
    LIMIT 1`,
  )
  const added = addedRows.at(0)
  assert(added, 404, 'Not found')
  assertReplayedTopic(added.card_topic_id, cardId)
  return { ...row, card_id: added.id }
}

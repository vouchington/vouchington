// A foreign key into a retiring partition parent that has neither a preDetachReferenceCleanups
// declaration nor a retirementReferenceTables entry, with the reason it cannot block a supported
// retirement path. The schema test requires a non-empty reason.
// https://github.com/vouchington/vouchington/issues/6906
export const retainedPartitionForeignKeys: Readonly<Record<string, string>> = {
  'active_user_data_request_claims.active_user_data_request_claims_request_id_fkey -> user_data_requests':
    'A claim exists only while its request has neither completed_at nor failed_at: the ' +
    'trigger_user_data_requests_sync_active_claim trigger deletes it on the terminal update. ' +
    'retireUserDataRequestRange refuses a range holding any unfinished request, under ACCESS ' +
    'EXCLUSIVE parent locks, so no claim can reference a retiring child. That path does not run ' +
    'beforeRetireMonthlyPartition or read retirementReferenceTables.',
}

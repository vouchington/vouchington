# Conversations

Conversations are durable transcript records shared between a member's native devices. Native
clients generate assistant responses on device or through their configured endpoint, then persist
completed turns through the transcript API.
Native clients generate conversation titles and save them through
`PATCH /api/v1/my/conversations/:conversationId`.

## Activity and row timestamps

`last_activity_at` records message, participant and conversation-metadata activity. Direct-message
and modmail list ordering and cursor boundaries use this timestamp with `id` as the tie-breaker.
The database owns `updated_at` through its row-update trigger; services do not assign it.

## Native Client Flow

```mermaid
flowchart TD
  input[Native chat] --> selection{Provider selection}
  selection --> local[On-device model or configured endpoint]
  local --> persist[POST /api/v1/conversations/:conversationId/client-generated-chat]
  persist --> reconcile[Reconcile persisted user and assistant messages]
```

The public transcript DTOs expose conversation identity, title and timestamps, and message identity,
content, timestamps and completion (`completed`, `incomplete`, or `failed`). They omit execution
identities and stored error diagnostics. A submitted turn uses the client's ordered UUIDv7
`user_message_id` and `assistant_message_id`, scoped to its conversation, as its identity. Clients persist both IDs before sending
and reuse them with identical text on retries. The existing message primary key and a conversation
row lock make duplicate submissions return the original pair atomically; changed content or partial
identity reuse returns 409, as does a retry that names a different `model_provider` or
`model_name`. Both stored message JSON values carry an opaque SHA-256 fingerprint of the ordered ID
pair, so recombining messages from separate turns also conflicts. The stored assistant JSON also
records the completion `model_provider` and `model_name`. The fingerprint and model metadata are
omitted from public DTOs. A turn is never rejected because the conversation holds an incomplete
assistant placeholder; incomplete placeholders remain readable in history.

Native agents use the user MCP server over OAuth for agent tools. Conversation transcripts remain
on the REST API described above. See [MCP Tools](mcp/README.md).

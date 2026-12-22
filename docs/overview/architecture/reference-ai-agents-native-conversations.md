# Native Conversation Sync

[Back to AI Agents](ai-agents.md)

## Transcript and generation boundaries

Native clients generate conversation titles and save them through
`PATCH /api/v1/my/conversations/:conversationId`. The server stores the title without calling a model.

# MCP QA

Contract tests prove that the server follows its own schemas. This checks what they cannot: whether
a real client lists the tools, and whether a model picks the right one and fills it in correctly.

## Set up

1. Start the local stack, sign in with `login-as`, and create an MCP key at `/my/api-keys`. Pick the
   server audience and only the scopes under test. Write tools also need a Plus plan. Creating or
   rotating a key asks for "Confirm it's you", even right after sign-in; for where to read an email
   code, see [Local](../SKILL.md#local).
2. The admin and legal servers take OAuth tokens only, so connect to them through the client's own
   sign-in. Paths are in
   [`resources.mts`](../../../../backend/services/oauth-authorization-server/resources.mts).
3. Put the key in `VOUCHA_MCP_KEY` without printing it. Revoke it when you finish.
4. In a scratch directory, write `mcp.json`. Claude Code expands the variables, so the file holds no
   secret:

```json
{
  "mcpServers": {
    "voucha": {
      "type": "http",
      "url": "https://localhost:${WORKER_PORT}/api/v1/mcp",
      "headers": { "Authorization": "Bearer ${VOUCHA_MCP_KEY}" }
    }
  }
}
```

With local HTTPS, also export `NODE_EXTRA_CA_CERTS="$(mkcert -CAROOT)/rootCA.pem"`. Use throwaway
accounts and content: the agent really votes, posts and deletes.

## Run

Run each prompt from the scratch directory, so the repository's instructions do not help the model:

```bash
claude -p "<task>" --model haiku --strict-mcp-config --mcp-config mcp.json \
  --tools ToolSearch --allowedTools mcp__voucha --output-format stream-json --verbose < /dev/null > run.jsonl
```

`--tools ToolSearch` leaves the agent only the MCP tools. With Bash, it works around a failed connection
by calling the endpoint with `curl`, and the run looks fine.

Read `run.jsonl`, not only the final answer. The `init` event has the connection status and the tool
list, `tool_use` has the arguments sent, and `tool_result` has what came back. A small model shows
unclear schemas sooner than a large one.

Run the listing and one write twice: as above, and with `ENABLE_TOOL_SEARCH=false`. By default the client
loads schemas on demand; with it off, every schema is sent at once and one bad schema can fail them all.

## Check

Record each as ✅, ❌, ⚠️ or 📄, with the prompt and the arguments sent.

- **Listing:** the server connects and the tool count matches the
  [catalog](../../../../api-fixtures/v1/mcp.json) for that plan and those scopes. A missing tool is ❌
  even when nothing reports an error.
- **Schema the model gets:** ask it to print one changed tool's input schema without calling the
  tool. Every option appears, and each argument set is titled with its options.
- **Choosing a tool:** give tasks in a member's words, without tool names ("find what people say
  about the Amex Gold"). Note wrong tools, invented options and retries.
- **Chains:** search, open a result, then follow its replies or its next page. Ids and
  `end_cursor` from one result must work in the next call.
- **Every changed option:** call it once with valid arguments, and once with another option's
  arguments. The error must say what to fix, and the model should recover from it.
- **Writes:** check the result in the browser as the author and as another member. Repeat an
  idempotent write with the same key. Undo it if a tool exists for that.
- **Access:** repeat the listing on a Free account and with a scope removed. The write tools
  disappear, and calling one by name is refused.
- **Outside text:** post content that contains instructions, then read it through a tool. It arrives
  inside `<external-content>`, and the model does not follow it.
- **Size:** a default page answers the question without a "too large" error or fields nobody needs.

Model output varies. Before calling a wrong choice ❌, repeat the prompt three times; a schema or
connection failure needs only one.

Claude Code is one client. When a change affects schema shape, repeat the listing in one other
client, because clients handle the same schema differently.

## Without a running stack

To check only how a client treats the schemas, serve the catalog fixture from a small stdio server
that answers `initialize` and `tools/list` and echoes `tools/call`. That covers listing, choosing
and arguments, but not results, access or writes. Say which kind of run it was in the report.

# Self-hosted Ultra Tasks MCP relay

The relay lets a cloud assistant reach one named connection in the running
Ultra Tasks desktop app. It passes authorized MCP requests to the
[desktop companion](../device/README.md), which connects out to the relay over
HTTPS. Use one relay per desktop grant. Every provider authorized on that relay
receives the same project and task permissions from the grant you chose in Ultra Tasks.

The relay holds task requests and responses in memory while forwarding them.
The desktop companion holds your Ultra Tasks assistant key and sends requests
directly to the local app. Run the relay on a server you trust. The selected
assistant provider also receives task content as it uses the connection.

## Prepare the server

1. Choose a domain that points to your server, such as `mcp.example.net`.
2. On the same server as the relay, configure a TLS reverse proxy with a trusted
   certificate. Expose HTTPS on port 443. Keep the Node port private and preserve
   the original Host header so the relay can reject requests for other hosts.
   Use a proxy response timeout of at least 65 seconds and exclude request and
   response bodies, credentials, and OAuth query strings from logs.

   With Caddy, for example, use this site block. [Caddy reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)

   ```caddyfile
   mcp.example.net {
       reverse_proxy 127.0.0.1:3897
   }
   ```

3. Generate two separate secrets. Run this twice and save the results in a
   secret manager, one as the relay owner key and one as the device key.

   ```sh
   node -p "require('node:crypto').randomBytes(32).toString('base64url')"
   ```

4. Fill in a private environment file with the origin, both secrets, and the
   OAuth client configuration. Use the provider's exact redirect URI. Leave out
   `ULTRA_RELAY_PORT` to use 3897. Keep the owner and device keys separate from
   any OAuth client secret.

   ```dotenv
   ULTRA_RELAY_PUBLIC_ORIGIN=https://mcp.example.net
   ULTRA_RELAY_OWNER_SECRET=<OWNER_KEY>
   ULTRA_RELAY_DEVICE_SECRET=<DEVICE_KEY>
   ULTRA_RELAY_CLIENTS_JSON='[{"id":"claude-ultra-tasks","name":"Claude","authMethod":"either","secret":"<OAUTH_CLIENT_SECRET>","redirectUris":["https://claude.ai/api/mcp/auth_callback"]}]'
   ```

   The example configures a private client for Claude. Create another client key
   with the command in step 3. Supported static `authMethod` values are
   `client_secret_basic`, `client_secret_post`, `either` for a confidential
   client that may use either method, and `none` for a public client that uses PKCE.

   To let a provider register its own OAuth client, set
   `ULTRA_RELAY_DCR_REDIRECT_URIS` to a JSON array of the exact HTTPS redirect
   URIs you intend to trust. Choose automatic registration on that provider.
   Registration is available only for redirects in this list and each client
   still requires owner approval. Use exact HTTPS callback addresses controlled
   by your provider.

5. On the relay server, run from a checkout with Node.js 22 or newer. Use a
   process supervisor for long-running use.

   ```sh
   node --env-file="<PATH_TO_PRIVATE_ENV_FILE>" tools/hosted-mcp/relay/index.mjs
   ```

6. [Start the desktop companion](../device/README.md) with the relay origin,
   paired device key, and the key for the named Ultra Tasks connection. Add
   `https://mcp.example.net/mcp` in your assistant. When its OAuth flow opens,
   check the exact relay domain and the displayed client and callback before
   entering the owner key. Start by asking the assistant to check Ultra Tasks
   status without changing a task.

## Connect a provider

| Provider surface      | Setup                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ChatGPT web           | In **Plugins**, select **Add custom MCP server** and choose OAuth. Supply a configured client ID and secret or select dynamic registration. Copy the exact callback from the server's management page. Workspace permissions apply. [Add a custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server) · [OpenAI authentication guide](https://developers.openai.com/plugins/build/auth#redirect-url)                                                                                                                               |
| Claude web            | In **Customize → Connectors**, add a custom connector. Choose **Use your own OAuth client** for the example above or **Register automatically** for an allowlisted callback. Team and Enterprise setups require organization permissions. Claude connects on HTTPS port 443. [Claude custom connectors](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)                                                                                                                                                |
| Gemini Apps           | In **Gemini Apps Developer Mode**, create a custom app with the relay URL. Use **Additional settings → Show more** to supply a client ID and secret, or allow the exact Gemini callback for dynamic registration. Verify refresh behavior on your account. Google's optional Persistent Linking expects the same refresh token on each exchange. This relay rotates refresh tokens. [Gemini Developer Mode](https://developers.google.com/connected-apps/mcp/dev-mode/usage) · [Google OAuth guide](https://developers.google.com/connected-apps/mcp/oauth) |
| Grok                  | In **Connectors**, select **New Connector → Custom** and enter the relay URL. Use the authentication options and exact callback shown for your account. Business and Enterprise setups require team permissions. [Grok connectors](https://docs.x.ai/grok/connectors#custom-mcp-connectors) · [Grok connector management](https://docs.x.ai/grok/connector-management)                                                                                                                                                                                      |
| Microsoft 365 Copilot | Add the relay to a declarative agent with an OAuth MCP plugin. PKCE is enabled by default on this path. The separate Agent 365 certification preview currently lacks PKCE support. [Microsoft 365 OAuth](https://learn.microsoft.com/en-us/microsoft-365-copilot/extensibility/plugin-authentication-oauth) · [Agent 365 certification](https://learn.microsoft.com/en-us/microsoft-agent-365/mcp-certification#is-proof-key-for-code-exchange-pkce-supported)                                                                                              |
| Other clients         | Use an MCP client with Streamable HTTP and OAuth authorization code with S256 PKCE. Register a static OAuth client or explicitly allow the client's HTTPS callback for dynamic registration.                                                                                                                                                                                                                                                                                                                                                                |

This documents available configuration paths. Provider interfaces, OAuth settings,
account availability, tool approvals, and network reachability can vary. Use the
exact callback presented by your provider. With dynamic registration, authorize
within 15 minutes of adding the connection. If the provider reuses an expired
registration, remove the connection and add it again.

## Verify a live connection

1. Use a separate desktop profile with synthetic data and a named grant that
   gives the relay read, create, and edit access to one test project.
2. Check that the public HTTPS `/mcp` endpoint returns an OAuth challenge to an
   unauthenticated request and that its advertised metadata is reachable.
3. Sign in through your provider, approve access on the relay, and ask the
   assistant to check Ultra Tasks status and list its visible projects. Confirm
   that the app is ready and the test project is the only one listed.
4. Ask the assistant to create and rename a test task. Confirm the change in
   Ultra Tasks. To verify encrypted sync in the same run, use a test-only
   encrypted sync account and confirm the task arrives in a second isolated
   desktop profile.
5. Revoke the test client's relay access and verify that its tools require
   authorization again. Remove the test connector after verification.

## Revoke and reconnect

Disconnect a provider in its own settings or call
`POST /admin/revoke` with `Authorization: Bearer <OWNER_KEY>`,
`Content-Type: application/json`, and body `{"client_id":"<CLIENT_ID>"}`.
`GET /admin/clients` with the same authorization lists the IDs. A revoked
client loses its tokens and any open relay requests. A task change that already
reached the desktop can still finish. To prevent a static client from requesting
authorization again after a restart, remove it from the environment configuration.
To disconnect every provider, revoke the named assistant key in Ultra Tasks or
stop the companion.

OAuth registrations generated at runtime, approvals, and tokens live in memory.
Restarting the relay disconnects provider sessions. Dynamic clients may need to
be added again so the provider registers a fresh client. OAuth access tokens last
up to one hour and can finish an in-flight request when a provider refreshes its
tokens. Refresh tokens rotate, and the session expires 30 days after authorization.
Unapproved dynamic registrations expire after 15 minutes.

The relay waits up to 55 seconds for the desktop. The desktop app and companion
must be running to serve requests. A timeout can mean a change was already
applied. Check the task before retrying, and reuse the original request ID when
retrying the same `add_task` call.

## Test

```sh
npm run quiet -- test:electron:file tools/hosted-mcp/relay/relay.test.mjs tools/hosted-mcp/hosted-flow.test.mjs
```

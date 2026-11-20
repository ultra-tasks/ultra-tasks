# Hosted MCP device companion

The companion runs next to Ultra Tasks Desktop. It polls your self-hosted relay
over outbound HTTPS and sends each request to `http://127.0.0.1:3876/mcp`. It
uses the permissions of one named assistant connection in Ultra Tasks.

The relay operator and the assistant provider can see task information that
passes through the connection. Use a trusted relay and grant only the projects
and actions the assistant needs. The local assistant key stays on this computer.

## Set up the desktop

1. Set up the [self-hosted relay](../relay/README.md) and get its HTTPS URL and
   device key from the operator.
2. In Ultra Tasks Desktop, search Settings for **Assistant access**. Enable it,
   create a named connection for the relay, choose its permissions and save the
   one-time assistant access key. **Hosted relay setup** shows the companion
   instructions for the connection. A separate grant lets you revoke its access
   without interrupting local assistants.
3. Save this configuration in a file outside your repositories that only your
   account can read. Fill in the values locally.

   ```dotenv
   ULTRA_TASKS_RELAY_URL=https://your-relay.example
   ULTRA_TASKS_RELAY_DEVICE_KEY=<RELAY_DEVICE_KEY>
   ULTRA_TASKS_LOCAL_ASSISTANT_KEY=<LOCAL_ASSISTANT_KEY>
   ```

   `ULTRA_TASKS_RELAY_DEVICE_KEY` is the value set as
   `ULTRA_RELAY_DEVICE_SECRET` on the relay. The local assistant key begins with
   `sp_mcp_connection_`.

4. With Node.js 22 or newer, run this command from the Ultra Tasks source
   folder. Keep the app and the companion running while the assistant needs
   access.

   ```sh
   node --env-file="<PATH_TO_PRIVATE_ENV_FILE>" tools/hosted-mcp/device/index.cjs
   ```

5. In a compatible assistant, add the HTTPS relay’s `/mcp` endpoint as a custom
   MCP connection and authorize it through the relay. Ask the assistant to check
   Ultra Tasks status to exercise the connection without changing a task.

If connectivity drops, the companion retries polling. A failed reply may retry
the delivery of the result without replaying the local MCP request. If a tool
reports an uncertain outcome, check the task before asking the assistant to retry.
To disconnect, stop the companion for temporary downtime, or revoke the named
Ultra Tasks key and the corresponding relay access for a lasting disconnect.

## Test

```sh
npm run quiet -- test:electron:file tools/hosted-mcp/device/index.test.cjs
```

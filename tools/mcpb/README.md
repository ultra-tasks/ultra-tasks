# Ultra Tasks extension for Claude Desktop

This extension connects Claude Desktop to the Ultra Tasks app on the same
computer. It relays requests over stdio to `http://127.0.0.1:3876/mcp`.
Ultra Tasks checks every request against the projects and permissions you grant.

## Install

1. In Ultra Tasks settings, open **Assistant access**, turn it on, and create a
   **Claude Desktop** connection. Choose the projects and actions Claude may
   access, then copy the connection's access key.
2. Download `ultra-tasks.mcpb` from the
   [GitHub release](https://github.com/ultra-tasks/ultra-tasks/releases) for your
   Ultra Tasks version. Releases up to 0.5.0-beta.1 do not include it. For those,
   [build it from source](#build-from-source).
3. In Claude Desktop, open **Settings → Desktop app → Extensions → Manage**.
   Under **Advanced settings**, choose **Install Extension…** and select the
   bundle. Paste the access key in the extension settings.
4. Keep Ultra Tasks running. In Claude Desktop, select **Ultra Tasks** under
   **Connectors** and ask it which task actions it can use.

If you replace the access key in Ultra Tasks, update it in Claude Desktop as
well. Ultra Tasks runs the bridge locally. Claude can send task results to its
model provider when using a cloud model.

## Build from source

From a source checkout with dependencies installed, run
`node tools/mcpb/pack.js`. The bundle is saved to `dist/ultra-tasks.mcpb`.

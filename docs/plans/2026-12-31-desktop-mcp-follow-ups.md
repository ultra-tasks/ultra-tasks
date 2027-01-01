# Desktop MCP follow-ups

Plan for the gaps left in [assistant access](../wiki/3.01-API.md#assistant-access-mcp) after the 0.5.0 beta. The endpoint, permissions, tools and relay are built. The design and its history are in the [original plan](2026-09-22-local-desktop-mcp.md).

Already done alongside this plan: `ultra-tasks.mcpb` is packed into desktop releases, and the relay and companion tests run in CI and before a desktop release.

## 1. Test real assistants (next, blocks promoting 0.5.0)

The automated smoke calls the endpoint directly. No run with Claude Code, Codex or Claude Desktop against a real build is recorded.

1. Build a candidate with **Desktop GitHub Release**, `publish_release=false`. This also exercises the new extension packaging. Download the app and `ultra-tasks.mcpb` from that run.
2. Use a separate profile with synthetic tasks in two projects. Create one connection per assistant, limited to one project, with read, create, edit and complete permissions.
3. Follow the in-app setup text exactly for each assistant and run the checks below.

| Client         | Platforms      | Setup under test             |
| -------------- | -------------- | ---------------------------- |
| Claude Code    | macOS          | `claude mcp add` command     |
| Codex          | macOS          | `~/.codex/config.toml` entry |
| Claude Desktop | macOS, Windows | `ultra-tasks.mcpb` and key   |

Checks for each client:

- It connects and lists only the granted tools.
- It lists only the allowed project, and cannot read a task in the other one.
- It adds, edits and completes a task, and the change shows in the app.
- A delete request, with that permission granted, waits for approval in the app.
- It reports a clear error after the key is revoked, and when the app is closed.

**Done when** the results, with client and app versions, are recorded here and every setup text that failed is fixed. Gemini CLI, VS Code, Cursor, LM Studio and Ollama use the same endpoint; test them as users report problems.

## 2. Run the desktop tests before a release (small)

`desktop-release.yml` runs `test:ci`, which leaves out `test:electron`. The endpoint's own tests therefore run only on pull requests, and work committed straight to `main` can be released without them.

Add `npm run test:electron` to the `validate` job. **Done when** a `publish_release=false` run passes with it.

## 3. Mac App Store (decision needed)

`build/entitlements.mas.plist` has no `com.apple.security.network.server`, so the sandbox is expected to refuse the listener and the panel to show `PERMISSION_DENIED`. The direct download is not sandboxed this way.

1. Decide whether a Mac App Store release is planned. If not, stop here.
2. Make a MAS development build without the entitlement and confirm the refusal. Add the entitlement and confirm that the endpoint answers.
3. Ship the entitlement in a release of its own, with review notes that name the feature, its default-off switch and the loopback-only address. If App Review rejects it, revert that commit only.

Until then, direct Mac App Store users to the website download for assistant access.

## 4. Snap (only on demand)

The plan of record accepts that assistant access may not work in the Snap. Check it once if a Snap release is made or a user reports it: install the built Snap, enable access and call `get_status`. Document the result. Make no permission changes without an observed failure.

## 5. MCP 2026-07-28 (wait)

Stay on 2025-03-26 through 2025-11-25. Checked on 2026-12-31 with the official `@modelcontextprotocol/client` 2.6.0 against the in-repo protocol handler: its default mode connects directly, and its `auto` mode tries `server/discover`, gets a 400 and falls back to `initialize`. Listing and calling a tool worked in both modes.

Add the newer version when a supported client drops the fallback, or when a needed feature exists only there. Repeat the check above before each stable release.

## 6. Tauri desktop (scope with the migration)

The Tauri app has no local REST or MCP service. The [evaluation](../tauri-desktop-evaluation.md) lists both as still to port. If Tauri is to replace Electron, assistant access must be ported first or announced as a removed feature. Plan it there, and reuse the renderer routes, the permission model and the smoke scenarios.

## Order

1. Section 2, then a candidate build.
2. Section 1 on that build, with fixes.
3. Section 3 after the decision.
4. Sections 4 to 6 when their trigger occurs.

No step changes synced data or the sync protocol.

# Ultra Tasks 0.5.0

This release expands desktop assistant access, clarifies account sync status, and introduces opt-in previews for the plugin marketplace and Tauri desktop app.

## What's new

### Assistant access

- In the Electron desktop app, create separate assistant connections and choose which projects and actions each can access. Allowed actions include reading and capturing tasks, editing task details, organizing tasks, and managing recurrence. You can replace or revoke each connection's key independently.
- Connect local assistants directly. For cloud assistants, run a self-hosted HTTPS relay and the desktop companion. The app and companion must stay open, and the relay and assistant provider can see the task data you choose to share. [Assistant setup guide](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/wiki/3.01-API.md#assistant-access-mcp)

### Accounts and everyday work

- Account status distinguishes changes waiting to sync from an active transfer. During sync, it shows when the app is preparing, transferring, or applying updates.
- Find connections by provider in Integrations. Settings gives built-in features their own controls and keeps downloaded plugins in Marketplace.

### Plugin marketplace pilot

- Experiment with linking a public GitHub release on desktop, reviewing its version and access, and approving installation and updates yourself. ZIP import remains available.
- The public catalog is limited to releases accepted through maintainer review. Linked releases used on your own device stay separate from the public catalog. [Plugin guide](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/wiki/2.21-Manage-Plugins.md)

### Tauri desktop preview

Tauri is a separately built, opt-in desktop preview. Standard desktop downloads use Electron. The local trial keeps a separate profile and can import an encrypted Electron migration file. A separate Windows account-sync pilot uses its own profile and protected session storage. [Tauri evaluation guide](https://github.com/ultra-tasks/ultra-tasks/blob/main/docs/tauri-desktop-evaluation.md)

This release incorporates upstream changes from Super Productivity. [Upstream base 25cce3b3](https://github.com/super-productivity/super-productivity/commit/25cce3b318e0609cfd93f55236da70d0917c501b)

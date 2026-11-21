# Focus Snapshot

Focus Snapshot is the Ultra Tasks reference report for the desktop Marketplace. It
shows the estimate and tracked time for the tasks a user selects. The public
package contains two JSON files. Ultra Tasks supplies the selected task fields,
formats the report, and displays it as plain text.

## Create a release

1. Copy the files from this directory to the root of your plugin's GitHub
   repository, including .gitattributes. If you reuse the starter source, place
   the [Ultra Tasks license](../../../../LICENSE) at the root as LICENSE and
   retain the source attribution. Commit the license before tagging the release.
2. Set the manifest ID to your lowercase GitHub owner followed by a unique
   suffix, such as company.focus-snapshot. Keep that ID when you publish updates.
   Set the release version in manifest.json.
3. Edit summary.json. Pick the columns title, estimate, and tracked in the order
   you want. Include title and use each column at most once. includeTotals
   adds a total for the time columns you choose. Give the report a heading of up
   to 120 characters.
4. Commit the two JSON files, tag the commit with the manifest version, and run
   the build from that commit with Python 3. Use python3 in place of python if
   that is your Python command.

   python pack.py

   The command prints the SHA-256 and writes dist/public/plugin.zip. It
   packages the exact committed bytes with fixed ZIP timestamps. The workflow
   compares both files against the tagged commit.

5. Create a GitHub release for the tag with release notes. Attach the ZIP as
   plugin.zip. GitHub's automatically generated source ZIP is a separate asset.
6. In Ultra Tasks desktop, open **Settings → Marketplace → Discover** and choose
   **Submit a release**. Enter the exact GitHub release URL. For your test steps,
   ask the reviewer to select two tasks with different estimates and tracked times,
   open the report, and verify the rows and totals.

For a later version, add a new tag and submit that release. See the
[Marketplace publishing guide](../../../../docs/plugin-development.md#get-listed-in-the-app).

## Try the personal API demo

Build a separate ZIP for Phase 2 with this command.

    python pack.py --personal

This writes dist/personal/plugin.zip. The personal demo runs JavaScript in the
trusted legacy plugin environment. It uses the same report columns for the task
open in the detail panel. Use **Marketplace → Installed → Install from a ZIP file**,
then enable the demo and run **Focus Snapshot (personal demo)** from the plugin
menu. For GitHub linking, attach this ZIP to a release in a separate personal
repository and match its manifest owner to that repository. The public review
workflow accepts the two-file JSON package.

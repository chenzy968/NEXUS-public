# Obsidian interoperability

## Implemented now

- NEXUS Notes can connect to a selected Obsidian vault without copying it.
- Nested Markdown files are listed recursively.
- YAML frontmatter and Obsidian `[[wikilinks]]` are preserved when a note is edited.
- The current note can be opened through the `obsidian://` URI.
- Quick capture appends timestamped entries to `NEXUS Inbox.md` in the active vault.
- AI requests search titles, paths, frontmatter and full note bodies for relevant context.

## Why Obsidian plugins cannot run unchanged

An Obsidian plugin depends on the private/shared `obsidian` package and expects `App`, `Vault`,
`MetadataCache`, `Workspace`, view registration and Obsidian's DOM environment. NEXUS has a
separate plugin contract and cannot safely execute an arbitrary `main.js` directly in its renderer.

## Planned compatibility layers

### 1. Capability bridge

A small companion Obsidian plugin exposes explicit commands and file capabilities to NEXUS through
a local, authenticated IPC bridge. This is the safest first step for command-only or service-level
plugins.

### 2. Manifest adapter

NEXUS imports an Obsidian plugin manifest, maps its commands/settings to NEXUS commands and exposes
supported capabilities with granular permissions.

### 3. Obsidian API shim

UI-less plugins run in an isolated worker with adapters for:

- `Vault` file operations;
- `MetadataCache` backlinks/tags/headings;
- `Commands`;
- plugin settings storage;
- limited `Workspace.openLinkText` navigation.

Editor extensions and arbitrary custom panes require a separate DOM compatibility host and should
be supported after the utility-plugin path is stable.

## Security rules

- Never inject an Obsidian plugin into the main window.
- Vault access must be scoped to the connected vault.
- Network and filesystem permissions must be declared and approved.
- Plugin updates must be versioned and schema-validated.

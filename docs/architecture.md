# NEXUS architecture

NEXUS is a Windows-first desktop companion whose visible product is assembled from plugins.

## Runtime split

- **Main process**: lifecycle, windows, permissions, persistence, native Windows integration.
- **Preload bridge**: typed, narrow IPC API. No Node.js access is exposed to plugin UI.
- **Renderer host**: plugin registry, layout runtime and surface rendering.
- **Built-in plugins**: Core, Island, Notes, AI, Studio and Store. They use the same contribution
  contracts that external plugins will use.

## Plugin contributions

A plugin manifest can contribute:

- widgets that render in the compact island or expanded panel;
- commands and settings sections;
- themes and layout presets;
- future marketplace entries.

Widgets never receive direct filesystem, shell or credential access. Those operations must go
through permissioned Core services.

## Layout ownership

Core persists a versioned layout document. Island is the presentation host and does not own
business data. Studio edits the layout through the same public layout API used by future plugins.

The compact island and expanded panel have independent canvases and item placement. This allows
the same widget to use different sizes and positions in each state.

## Native window direction

The OS-level island will use a frameless, always-on-top transparent window. Windows 11 materials
will be implemented with native DWM Acrylic for the floating island and Mica for the Studio
window. CSS `backdrop-filter` is only the renderer fallback.

Click outside an expanded island will be handled by the native window blur path, with an
in-canvas fallback for the Studio preview.

## Local data services

- Notes are standard Markdown files stored in the NEXUS user-data directory or directly in a
  user-selected Obsidian vault. Nested directories and YAML frontmatter are preserved.
- Schedule events are validated records stored in `schedule.json`.
- AI settings are stored by Core. API keys use Electron `safeStorage`; renderer code only receives
  a `apiKeyConfigured` flag.
- AI requests run in the main process through Chat Completions or Responses. An allow-listed
  action planner uses the same native calendar and note services as the UI; unknown capabilities,
  arbitrary paths and execution are rejected. Changes/removals require a short-lived, window-bound
  proposal, with freshness checks before execution. Renderer processes run in Electron's sandbox.
- Voice recognition has separate DeepSeek, Whisper-compatible, whisper.cpp and Qwen ASR adapters.
  Only an explicit UI recording action grants temporary audio permission. No camera permission is
  granted. The OpenLess option accepts its normal text insertion rather than embedding its code.
- Knowledge retrieval combines local TF-IDF or optional cached semantic embeddings with a bounded
  graph neighborhood selected by the LLM. Markdown links remain the source of backlink counts;
  per-vault sidecars hold mention, retrieval and personal-memory metadata. See `ai-workspace.md`.

# NEXUS Plugin Forge

NEXUS Forge is a conversational API-plugin builder. It applies the same useful
parts of an agentic coding loop as Codex: gather context, state a plan, produce
an artifact, validate it, repair concrete failures and keep the previous version
available for iteration.

## User flow

1. Configure the generation model in the AI workspace.
2. Open **造插件** and describe the desired desktop capability.
3. Paste a cURL request, OpenAPI fragment, endpoint notes and/or a sample response.
4. Generate a draft. Forge asks a focused question if the API contract is ambiguous.
5. Inspect the native compact and expanded live preview.
6. Install the draft, open its API connection panel and store the credential.
7. Test the saved connection. Forge audits all template paths against the real response.
8. Use **用真实响应校准** when fields need adjustment, then update the installed plugin.
9. Place a widget directly into the expanded canvas and continue refining it conversationally.

## Generation loop

The main process owns the prompt and calls the configured Responses-compatible
model. User text and API documentation are supplied as context; the API docs are
treated as untrusted data.

The model returns one JSON envelope with:

- a concise reply;
- `ready` or `needs_input`;
- a short implementation plan;
- clarification questions when necessary;
- a complete declarative plugin for ready results.

Before API input reaches the model, NEXUS removes likely bearer tokens, API keys,
cookies, URL query credentials and command-line credentials. The input inspector
also recognizes cURL, OpenAPI and JSON response examples and warns when a pasted
request uses a write method.

NEXUS validates the envelope and `forgePluginSchema`. If validation fails, it
makes one bounded repair request containing the exact Zod error paths and asks
for a complete corrected object. The renderer receives either a valid plugin or
the remaining validation errors; it never executes model-generated code.

The prompt contract lives in `src/main/services/forge.ts`. The distributable
authoring guidance lives in `skills/nexus-plugin-forge/SKILL.md`, with the shared
DSL reference next to it.

## Runtime boundary

Generated plugins are stored as packages in the NEXUS user-data directory:

```text
forge/<plugin-id>/plugin.json
forge/<plugin-id>/connection.json
```

`plugin.json` is schema-validated and declares only:

- one or more widget definitions;
- same-origin relative GET requests;
- text interpolation paths into the response;
- compact and expanded display templates;
- a native design archetype, semantic accent and compact emphasis;
- refresh interval and a supported icon.

The design archetypes are:

- `metric` for one to four dominant numbers;
- `monitor` for status plus recent activity;
- `feed` for stream- or timeline-first content;
- `narrative` for summary-first content.

The model chooses semantics, while NEXUS owns spacing, hierarchy, typography,
material, color application and resize behavior. There is no generated CSS.

## Evidence loop

After a connection succeeds, Forge checks every `{{response.*}}` and
`{{item.*}}` template against the returned JSON. Missing paths are shown before
the user installs or updates a widget.

The explicit **用真实响应校准** action sends the user-authorized response back to
the generation model along with the current plugin. This keeps stable plugin IDs
while fixing field paths and selecting a more accurate native hierarchy.

## Live preview and layout

Installed plugins render in fixed compact and expanded preview surfaces inside
Forge. The preview uses the same widget runtime as the desktop island.

Each declared widget can be placed directly into the expanded layout. If the
canvas is full, Forge extends it within the supported limits, finds a
non-overlapping position and opens the selected item in Studio.

Credentials are encrypted using Electron `safeStorage` and remain in the main
process. Renderer code receives only `apiKeyConfigured`. Requests reject
cross-origin redirects, credentials embedded in URLs, non-loopback HTTP,
oversized responses and attempts to override transport-level headers.

Fixed headers and plugin variables are non-secret connection settings. Do not
put credentials there.

## Validation

Validate a standalone plugin package with:

```powershell
node skills/nexus-plugin-forge/scripts/validate-plugin.mjs path\to\plugin.json
npm run check:forge
npm run typecheck
```

## Current limits

The first version focuses on read-only widgets because they are useful, easy to
iterate and have a much smaller attack surface than arbitrary plugin code.
Write actions, request bodies, per-widget forms and user-confirmed mutations need
explicit permission and action contracts before they should be added.

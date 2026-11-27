# Customization model

## Independent surfaces

`compact` and `expanded` are independent fixed-pixel canvases. Each stores:

- canvas width and height;
- snap step, corner radius, and overlap policy;
- Acrylic opacity and blur strength;
- widget instances, fixed pixel rectangles, stacking order, visibility and lock state.
- per-text typography overrides for each declared text slot.

## Editing experience

- Select a surface, then drag widgets to move them.
- Resize from the lower-right handle.
- Add, duplicate, hide, lock or remove widget instances.
- Tune the canvas size and material independently for compact and expanded states.
- Edits are persisted automatically through the preload bridge.

## Safety rules

- Widgets keep their pixel size when the canvas is resized.
- Widgets are constrained inside the canvas.
- Components cannot overlap unless overlap mode is explicitly enabled.
- Typography overrides are keyed by stable slot IDs, so plugin updates do not break custom text
  styles.
- Minimum widget sizes come from each plugin's widget declaration.
- The layout document is versioned and schema-validated before it is rendered or saved.
- Arbitrary CSS, JavaScript and filesystem paths are never accepted as layout data.

## Widget settings

Built-in widget definitions may provide an optional `settings` component with
`surface`, `props` and `onChange(nextProps)`. Studio renders it for the selected
instance and records updates in the layout undo history. Hardware monitoring uses
this for metric selection, labels, thresholds, units and refresh intervals.

The editor selects an `island` or `taskbar` target, each with its own v2 layout,
history and save queue. Taskbar compact canvases support 200–1000 × 28–48 pixels;
their expanded panels use the normal canvas limits. Widgets may set `targets`
to restrict their palette entry to one editor. The taskbar drag handle uses this
and activates native dragging only on the real taskbar overlay.

## Planned extensions

- Multiple named layout profiles and automatic profile switching.
- Conditional visibility by time, focus mode, app context and schedule state.
- Per-widget style tokens.
- Import/export and Studio presets contributed by third-party plugins.

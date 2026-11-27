import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { auditForgeWidget } from "../src/shared/forge-audit.ts";
import {
  inspectForgeSource,
  sanitizeForgeSource
} from "../src/shared/forge-input.ts";
import { forgePluginSchema } from "../src/shared/forge.ts";

const plugin = forgePluginSchema.parse(
  JSON.parse(
    await readFile(
      "skills/nexus-plugin-forge/assets/example-plugin.json",
      "utf8"
    )
  )
);
assert.equal(plugin.widgets[0].design.archetype, "metric");
assert.equal(plugin.widgets[0].design.accent, "ocean");

const legacy = structuredClone(plugin);
delete legacy.widgets[0].design;
assert.equal(forgePluginSchema.parse(legacy).widgets[0].design.archetype, "metric");

const invalidFeed = structuredClone(plugin);
invalidFeed.widgets[0].design.archetype = "feed";
assert.equal(forgePluginSchema.safeParse(invalidFeed).success, false);

const curl = await readFile(
  "skills/nexus-plugin-forge/assets/example-request.curl",
  "utf8"
);
const inspection = inspectForgeSource(curl);
assert.equal(inspection.kind, "curl");
assert.equal(inspection.method, "GET");
assert.equal(inspection.containsCredential, true);
assert.ok(inspection.paths.every((path) => !path.includes("DEMO_SECRET")));
const sanitized = sanitizeForgeSource(curl);
assert.ok(!sanitized.includes("DEMO_SECRET"));
assert.ok(!sanitized.includes("DEMO_TOKEN"));
assert.match(
  inspectForgeSource(curl.replace("--request GET", "--request POST")).warning ?? "",
  /只读 GET/
);

const complete = auditForgeWidget(plugin.widgets[0], {
  full_name: "electron/electron",
  description: "Build cross-platform desktop apps.",
  stargazers_count: 123_475,
  forks_count: 17_652,
  open_issues_count: 748
});
assert.equal(complete.ok, true);
assert.equal(complete.warnings.length, 0);

const incomplete = auditForgeWidget(plugin.widgets[0], {
  full_name: "electron/electron"
});
assert.equal(incomplete.ok, false);
assert.ok(
  incomplete.warnings.some((warning) => warning.includes("stargazers_count"))
);

console.log(
  `Forge checks passed · ${plugin.widgets.length} widget · ${inspection.paths.length} source path`
);

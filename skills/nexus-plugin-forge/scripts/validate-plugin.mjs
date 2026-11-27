#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { forgePluginSchema } from "../../../src/shared/forge.ts";

const target = process.argv[2];
if (!target) {
  console.error("Usage: node skills/nexus-plugin-forge/scripts/validate-plugin.mjs <plugin.json>");
  process.exitCode = 2;
} else {
  try {
    const input = await readFile(resolve(target), "utf8");
    const parsed = forgePluginSchema.safeParse(JSON.parse(input));
    if (!parsed.success) {
      console.error("Invalid NEXUS Forge plugin:");
      for (const issue of parsed.error.issues) {
        const path = issue.path.length ? issue.path.join(".") : "root";
        console.error(`- ${path}: ${issue.message}`);
      }
      process.exitCode = 1;
    } else {
      console.log(
        `Valid: ${parsed.data.name} (${parsed.data.id}), ${parsed.data.widgets.length} widget(s)`
      );
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

#!/usr/bin/env node

import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import {
  inspectForgeSource,
  sanitizeForgeSource
} from "../../../src/shared/forge-input.ts";

const target = process.argv[2];
if (!target) {
  console.error(
    "Usage: node skills/nexus-plugin-forge/scripts/inspect-api-input.mjs <curl-or-openapi-file>"
  );
  process.exitCode = 2;
} else {
  try {
    const raw = await readFile(resolve(target), "utf8");
    console.log(
      JSON.stringify(
        {
          inspection: inspectForgeSource(raw),
          sanitized: sanitizeForgeSource(raw)
        },
        null,
        2
      )
    );
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

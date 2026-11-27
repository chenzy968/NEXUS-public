import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_THEME_COLOR, hexToHsv, hsvToHex, normalizeThemeColor, themeTokens } from "../src/shared/theme.ts";

test("defaults to Klein blue and validates persisted color values", () => {
  assert.equal(DEFAULT_THEME_COLOR, "#002FA7");
  assert.equal(normalizeThemeColor(" #002fa7 "), "#002FA7");
  assert.equal(normalizeThemeColor("red"), null);
  assert.equal(normalizeThemeColor("#00f; color:red"), null);
  assert.equal(themeTokens("invalid")["--accent"], DEFAULT_THEME_COLOR);
});
test("spectrum conversions preserve selected colors including greys", () => {
  for (const color of ["#002FA7", "#FFFFFF", "#000000", "#808080", "#FF0000", "#00FF00", "#00FFFF", "#7A2EE3"]) assert.equal(hsvToHex(hexToHsv(color)), color);
  assert.equal(hsvToHex({ h: 360, s: 1, v: 1 }), "#FF0000");
});
test("chooses readable text for very light and very dark theme colors", () => {
  assert.equal(themeTokens("#FFFF00")["--accent-contrast"], "#111111");
  assert.equal(themeTokens("#002FA7")["--accent-contrast"], "#FFFFFF");
  assert.notEqual(themeTokens("#FFFF00")["--accent-text"], "rgb(255, 255, 0)");
  assert.equal(themeTokens("#002FA7")["--accent-rgb"], "0, 47, 167");
});

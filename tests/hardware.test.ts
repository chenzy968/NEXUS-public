import assert from "node:assert/strict";
import test from "node:test";
import { cpuUsage, hardwareReadSchema, hardwareSettings, hardwareValue, hardwareWidgetSchema, numericSensor, nvidiaMetrics } from "../src/shared/hardware.ts";

test("CPU usage requires a fresh valid interval and rejects counter resets", () => {
  assert.equal(cpuUsage(null, { idle: 10, total: 20 }), null);
  assert.equal(cpuUsage({ idle: 100, total: 200 }, { idle: 160, total: 300 }), 40);
  assert.equal(cpuUsage({ idle: 100, total: 200 }, { idle: 100, total: 200 }), null);
  assert.equal(cpuUsage({ idle: 100, total: 200 }, { idle: 1, total: 20 }), null);
  assert.equal(cpuUsage({ idle: 100, total: 200 }, { idle: 220, total: 300 }), null);
});
test("NVIDIA CSV handles multiple GPUs, quoted device names and missing sensors", () => {
  const values = nvidiaMetrics('0, "NVIDIA, Test GPU", 12, 52, 2048, 8192, 35.6\n1, Second GPU, [N/A], N/A, 0, 0, N/A');
  assert.equal(values.length, 10);
  assert.equal(values[0].device, "NVIDIA, Test GPU");
  assert.equal(values.find(value => value.id === "gpu.0.memory")?.value, 25);
  assert.equal(values.find(value => value.id === "gpu.0.memoryUsed")?.value, 2);
  assert.equal(values.find(value => value.id === "gpu.1.usage")?.value, null);
  assert.equal(values.find(value => value.id === "gpu.1.temperature")?.value, null);
  assert.equal(values.find(value => value.id === "gpu.1.memory")?.value, null);
  assert.equal(hardwareValue(values.find(value => value.id === "gpu.1.power")), "—");
  assert.equal(hardwareValue(values[1]), "52°C");
  assert.equal(hardwareValue(values[1], false), "52");
  assert.equal(hardwareValue(undefined), "—");
});
test("bad hardware output cannot become plausible numeric readings", () => {
  for (const input of ["N/A", "[Not Supported]", "", null, undefined, true, Infinity, "Infinity"]) assert.equal(numericSensor(input), null);
  assert.equal(numericSensor("101", 0, 100), null);
  assert.equal(numericSensor("0", 0, 100), 0);
  assert.deepEqual(nvidiaMetrics("garbage\n-1, GPU, 1, 10\n0.5, GPU, 1, 10"), []);
  const metric = nvidiaMetrics("0, GPU, 101, 200, 9000, 8000, -10");
  assert.ok(metric.filter(value => value.id !== "gpu.0.memoryUsed").every(value => value.value === null));
});
test("hardware requests have no command, path or shell capability", () => {
  assert.deepEqual(hardwareReadSchema.parse({}), { gpu: false, sensors: false, refresh: false });
  assert.equal(hardwareReadSchema.safeParse({ gpu: true, command: "whoami" }).success, false);
  assert.equal(hardwareReadSchema.safeParse({ sensors: true, path: "C:/test.exe" }).success, false);
  assert.equal(hardwareReadSchema.safeParse({ gpu: "yes" }).success, false);
});
test("widget settings reject unbounded polling and invalid custom colors", () => {
  for (const invalid of [{ intervalSeconds: 0 }, { intervalSeconds: 31 }, { metrics: [] }, { metrics: [{ id: "cpu.usage", color: "red" }] }, { metrics: [{ id: "cpu.usage", threshold: Infinity }] }]) {
    assert.equal(hardwareWidgetSchema.safeParse(invalid).success, false);
    assert.equal(hardwareSettings(invalid).intervalSeconds, 2);
  }
  const settings = hardwareWidgetSchema.parse({ metrics: [{ id: "gpu.0.temperature", label: "GPU", threshold: 80, color: "#002FA7" }], intervalSeconds: 5, showUnits: false });
  assert.equal(settings.metrics[0].threshold, 80);
  assert.equal(settings.showLabels, true);
});

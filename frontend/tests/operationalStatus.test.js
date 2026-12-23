import assert from "node:assert/strict";
import { test } from "node:test";
import {
  aggregateOperationalHealth,
  formatIncidentStatus,
  formatOperationalStatus,
  formatOperationalSummaryLine,
  formatWibTimestamp
} from "../src/utils/operationalStatus.js";

test("maps confirmed infrastructure health statuses accurately", () => {
  assert.deepEqual(formatOperationalStatus("healthy"), { key: "healthy", label: "Normal", tone: "green", icon: "checkCircle" });
  assert.deepEqual(formatOperationalStatus("online"), { key: "healthy", label: "Normal", tone: "green", icon: "checkCircle" });
  assert.deepEqual(formatOperationalStatus("warning"), { key: "warning", label: "Peringatan", tone: "amber", icon: "alertTriangle" });
  assert.deepEqual(formatOperationalStatus("degraded"), { key: "degraded", label: "Performa Menurun", tone: "amber", icon: "activity" });
  assert.deepEqual(formatOperationalStatus("critical"), { key: "critical", label: "Kritis", tone: "red", icon: "alertOctagon" });
  assert.deepEqual(formatOperationalStatus("offline"), { key: "offline", label: "Tidak Terhubung", tone: "red", icon: "xCircle" });
  assert.deepEqual(formatOperationalStatus("maintenance"), { key: "maintenance", label: "Pemeliharaan", tone: "blue", icon: "wrench" });
  assert.deepEqual(formatOperationalStatus("unknown"), { key: "unknown", label: "Tidak Diketahui", tone: "slate", icon: "helpCircle" });
});

test("unknown, null, missing, and unrecognized values never silently become Normal", () => {
  for (const val of [null, undefined, "", "   ", "mystery-state", 123]) {
    const res = formatOperationalStatus(val);
    assert.equal(res.key, "unknown");
    assert.equal(res.label, "Tidak Diketahui");
    assert.equal(res.tone, "slate");
  }
});

test("business workflow statuses are not conflated with infrastructure health", () => {
  for (const businessVal of ["active", "Aktif", "inactive", "pending", "disabled", "Lunas"]) {
    const res = formatOperationalStatus(businessVal);
    assert.equal(res.key, "unknown");
    assert.notEqual(res.key, "healthy");
  }
});

test("separates incident lifecycle status from infrastructure health", () => {
  assert.equal(formatIncidentStatus("open").label, "Terbuka");
  assert.equal(formatIncidentStatus("acknowledged").label, "Diakui");
  assert.equal(formatIncidentStatus("in_progress").label, "Dalam Penanganan");
  assert.equal(formatIncidentStatus("resolved").label, "Selesai");
  assert.equal(formatIncidentStatus("Selesai").tone, "green");
  assert.equal(formatIncidentStatus(null).key, "unknown");
});

test("converts UTC timestamps to Asia/Jakarta WIB and handles missing timestamps", () => {
  assert.equal(formatWibTimestamp(null), "—");
  assert.equal(formatWibTimestamp(""), "—");
  assert.equal(formatWibTimestamp("not-a-date"), "—");

  // 2026-12-23T07:35:00Z -> 14.35 WIB in Asia/Jakarta (UTC+7)
  const wib = formatWibTimestamp("2026-12-23T07:35:00Z");
  assert.match(wib, /23 Des 2026.*14[.:]35 WIB/);

  const line = formatOperationalSummaryLine("healthy", "2026-12-23T07:35:00Z");
  assert.match(line, /^Normal · Terakhir diperbarui: 23 Des 2026.*14[.:]35 WIB$/);

  const unknownLine = formatOperationalSummaryLine(null, null);
  assert.equal(unknownLine, "Tidak Diketahui · Data monitoring belum tersedia");
});

test("aggregates health without double counting or treating Unknown as Normal", () => {
  const summary = aggregateOperationalHealth([
    { id: "srv-1", monitoringStatus: "healthy" },
    { id: "srv-1", monitoringStatus: "healthy" }, // duplicate ID ignored
    { id: "srv-2", monitoringStatus: "warning" },
    { id: "srv-3", monitoringStatus: null },
    { id: "srv-4", monitoringStatus: "active" } // business status -> unknown
  ]);

  assert.deepEqual(summary, {
    total: 4,
    healthy: 1,
    warning: 1,
    degraded: 0,
    critical: 0,
    offline: 0,
    maintenance: 0,
    unknown: 2
  });
});

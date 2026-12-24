import { describe, expect, it } from "vitest";
import { getPresetById, NODE_DEFAULTS, NODE_KINDS, PRESET_TOPOLOGIES } from "../src/engine/presets";

describe("presets", () => {
  it("defines defaults for every node kind", () => {
    for (const kind of NODE_KINDS) {
      const spec = NODE_DEFAULTS[kind];
      expect(spec.capacityRps).toBeGreaterThan(0);
      expect(spec.baseLatencyMs).toBeGreaterThan(0);
      expect(spec.shortCode.length).toBeGreaterThan(0);
    }
  });

  it("ensures every preset has unique node IDs, valid edges, and at least one client", () => {
    expect(PRESET_TOPOLOGIES.length).toBeGreaterThanOrEqual(4);
    for (const preset of PRESET_TOPOLOGIES) {
      const ids = new Set(preset.nodes.map((n) => n.id));
      expect(ids.size).toBe(preset.nodes.length);
      expect(preset.nodes.some((n) => n.kind === "client")).toBe(true);
      for (const edge of preset.edges) {
        expect(ids.has(edge.source)).toBe(true);
        expect(ids.has(edge.target)).toBe(true);
        expect(edge.source).not.toBe(edge.target);
      }
    }
  });

  it("falls back safely when requesting an unknown preset ID", () => {
    expect(getPresetById("missing-id").id).toBe(PRESET_TOPOLOGIES[0].id);
  });
});

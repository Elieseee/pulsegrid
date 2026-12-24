import { describe, expect, it } from "vitest";
import {
  exportMermaidDiagram,
  exportTopologyJson,
  importTopologyJson,
} from "../src/engine/exporters";
import { PRESET_TOPOLOGIES } from "../src/engine/presets";
import { createInitialState } from "../src/engine/simulator";

describe("exporters", () => {
  it("round-trips topology JSON export and import", () => {
    const preset = PRESET_TOPOLOGIES[1];
    const json = exportTopologyJson(preset.nodes, preset.edges, preset.name);
    const parsed = importTopologyJson(json);

    expect(parsed.nodes.length).toBe(preset.nodes.length);
    expect(parsed.edges.length).toBe(preset.edges.length);
    expect(parsed.nodes[0].id).toBe(preset.nodes[0].id);
  });

  it("rejects malformed JSON and dangling edge references", () => {
    expect(() => importTopologyJson("{bad json")).toThrow(/Invalid JSON/);
    expect(() => importTopologyJson(JSON.stringify({ nodes: [] }))).toThrow(/arrays/);
    expect(() =>
      importTopologyJson(
        JSON.stringify({
          nodes: [{ id: "a", kind: "client" }],
          edges: [{ source: "a", target: "ghost" }],
        }),
      ),
    ).toThrow(/unknown node ID/);
    expect(() =>
      importTopologyJson(
        JSON.stringify({
          nodes: [{ id: "a", kind: "spaceship" }],
          edges: [],
        }),
      ),
    ).toThrow(/unsupported kind/);
  });

  it("generates sanitized Mermaid flowcharts with latency labels", () => {
    const state = createInitialState(PRESET_TOPOLOGIES[0]);
    const mermaid = exportMermaidDiagram(state.nodes, state.edges, state.nodeMetrics);
    expect(mermaid.startsWith("flowchart LR\n")).toBe(true);
    expect(mermaid).toContain("-->|");
    expect(mermaid).toContain("HEALTHY");
  });
});

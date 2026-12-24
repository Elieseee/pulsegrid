import { describe, expect, it } from "vitest";
import {
  decodeTopologyFromHash,
  encodeTopologyToHash,
  exportMermaidDiagram,
  exportTopologyJson,
  importTopologyJson,
} from "../src/engine/exporters";
import { PRESET_TOPOLOGIES } from "../src/engine/presets";
import { applyChaosScenario, createInitialState, stepSimulation } from "../src/engine/simulator";

describe("exporters", () => {
  it("round-trips topology JSON export and import", () => {
    const preset = PRESET_TOPOLOGIES[1];
    const json = exportTopologyJson(preset.nodes, preset.edges, preset.name);
    const parsed = importTopologyJson(json);

    expect(parsed.nodes.length).toBe(preset.nodes.length);
    expect(parsed.edges.length).toBe(preset.edges.length);
    expect(parsed.nodes[0].id).toBe(preset.nodes[0].id);
    expect(parsed.nodes[2].circuitBreakerEnabled).toBe(true);
  });

  it("imports legacy v1 JSON cleanly with safe defaults for v2 fields", () => {
    const legacy = JSON.stringify({
      version: "1.0",
      nodes: [{ id: "u", kind: "client", label: "Users", x: 50, y: 50 }],
      edges: [],
    });
    const parsed = importTopologyJson(legacy);
    expect(parsed.nodes[0].circuitBreakerEnabled).toBe(false);
    expect(parsed.nodes[0].maxRetries).toBe(0);
    expect(parsed.nodes[0].autoScale).toBe(false);
  });

  it("round-trips shareable URL hash encoding and rejects invalid hashes", () => {
    const preset = PRESET_TOPOLOGIES[0];
    const hash = encodeTopologyToHash(preset.nodes, preset.edges, 640);
    expect(hash.startsWith("#topo=")).toBe(true);
    const decoded = decodeTopologyFromHash(hash);
    expect(decoded).not.toBeNull();
    expect(decoded?.targetRps).toBe(640);
    expect(decoded?.nodes.length).toBe(preset.nodes.length);

    expect(decodeTopologyFromHash("")).toBeNull();
    expect(decodeTopologyFromHash("#topo=not-valid-base64!!!")).toBeNull();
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

  it("generates sanitized Mermaid flowcharts with latency and CB OPEN annotations", () => {
    let state = createInitialState(PRESET_TOPOLOGIES[0]);
    state = applyChaosScenario(state, "kill_db");
    state = stepSimulation(state, 0.05, () => 0.5);
    const mermaid = exportMermaidDiagram(state.nodes, state.edges, state.nodeMetrics);
    expect(mermaid.startsWith("flowchart LR\n")).toBe(true);
    expect(mermaid).toContain("-->|");
    expect(mermaid).toContain("CB OPEN");
  });
});

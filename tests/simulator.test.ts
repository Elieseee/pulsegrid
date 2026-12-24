import { describe, expect, it } from "vitest";
import { PRESET_TOPOLOGIES } from "../src/engine/presets";
import {
  addEdge,
  addNode,
  applyChaosScenario,
  createInitialState,
  moveNode,
  removeEdge,
  removeNode,
  stepSimulation,
  updateNode,
} from "../src/engine/simulator";

function makeDeterministicRng(seed = 42): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe("simulator", () => {
  it("initializes flow metrics and advances packets deterministically", () => {
    const preset = PRESET_TOPOLOGIES[0];
    let state = createInitialState(preset);
    const rng = makeDeterministicRng(7);

    expect(state.globalMetrics.totalRps).toBe(preset.defaultRps);
    expect(state.nodes.length).toBe(preset.nodes.length);

    for (let i = 0; i < 60; i++) {
      state = stepSimulation(state, 0.05, rng);
    }

    expect(state.elapsedSec).toBeCloseTo(3.0, 1);
    expect(state.packets.length).toBeGreaterThan(0);
    expect(state.history.length).toBeGreaterThan(5);
    expect(state.latencyWindow.length).toBeGreaterThan(0);
    expect(state.globalMetrics.p95LatencyMs).toBeGreaterThan(0);
  });

  it("caps visual packets for 60 FPS stability even at extreme RPS", () => {
    let state = { ...createInitialState(PRESET_TOPOLOGIES[2]), targetRps: 2000 };
    const rng = makeDeterministicRng(99);
    for (let i = 0; i < 80; i++) {
      state = stepSimulation(state, 0.05, rng);
    }
    expect(state.packets.length).toBeLessThanOrEqual(140);
  });

  it("supports immutable node and edge CRUD mutations", () => {
    let state = createInitialState(PRESET_TOPOLOGIES[0]);
    const initialNodes = state.nodes.length;
    const initialEdges = state.edges.length;

    const added = addNode(state, "service", 300, 300);
    state = added.state;
    expect(state.nodes.length).toBe(initialNodes + 1);

    state = moveNode(state, added.nodeId, 420, 310);
    expect(state.nodes.find((n) => n.id === added.nodeId)?.x).toBe(420);

    state = updateNode(state, added.nodeId, { replicas: 4, label: "Billing" });
    const updated = state.nodes.find((n) => n.id === added.nodeId);
    expect(updated?.replicas).toBe(4);
    expect(updated?.label).toBe("Billing");

    state = addEdge(state, "lb", added.nodeId, 9);
    expect(state.edges.length).toBe(initialEdges + 1);
    // Duplicate edge ignored
    state = addEdge(state, "lb", added.nodeId, 9);
    expect(state.edges.length).toBe(initialEdges + 1);

    const newEdge = state.edges.find((e) => e.target === added.nodeId);
    expect(newEdge).toBeDefined();
    if (newEdge) {
      state = removeEdge(state, newEdge.id);
      expect(state.edges.length).toBe(initialEdges);
    }

    state = removeNode(state, added.nodeId);
    expect(state.nodes.length).toBe(initialNodes);
  });

  it("applies and clears chaos engineering scenarios", () => {
    let state = createInitialState(PRESET_TOPOLOGIES[0]);

    state = applyChaosScenario(state, "kill_db");
    const db = state.nodes.find((n) => n.id === "db");
    expect(db?.fault).toBe("outage");
    expect(state.nodeMetrics.db.health).toBe("down");
    expect(state.globalMetrics.bottleneckNodeId).toBe("db");

    state = applyChaosScenario(state, "flush_cache");
    const redis = state.nodes.find((n) => n.id === "redis");
    expect(redis?.fault).toBe("cache_flush");

    state = applyChaosScenario(state, "spike");
    expect(state.trafficPattern).toBe("spike");

    state = applyChaosScenario(state, "clear");
    expect(state.trafficPattern).toBe("steady");
    expect(state.nodes.every((n) => n.fault === "none")).toBe(true);
  });

  it("reduces downstream database load when cache hit rate is high", () => {
    const base = createInitialState(PRESET_TOPOLOGIES[0]);
    const dbLoadWithCache = base.nodeMetrics.db.currentRps;
    const flushed = applyChaosScenario(base, "flush_cache");
    const dbLoadFlushed = flushed.nodeMetrics.db.currentRps;
    expect(dbLoadFlushed).toBeGreaterThan(dbLoadWithCache);
  });

  it("distributes load across replicas when scaling horizontally", () => {
    const base = createInitialState(PRESET_TOPOLOGIES[0]);
    const dbBefore = base.nodeMetrics.db.utilization;
    const scaled = updateNode(base, "db", { replicas: 3 });
    expect(scaled.nodeMetrics.db.utilization).toBeLessThan(dbBefore);
  });
});

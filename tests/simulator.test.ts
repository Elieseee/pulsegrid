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
    expect(state.events.length).toBeGreaterThanOrEqual(1);

    for (let i = 0; i < 60; i++) {
      state = stepSimulation(state, 0.05, rng);
    }

    expect(state.elapsedSec).toBeCloseTo(3.0, 1);
    expect(state.packets.length).toBeGreaterThan(0);
    expect(state.history.length).toBeGreaterThan(5);
    expect(state.latencySamples.length).toBeGreaterThan(0);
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

  it("trips circuit breaker OPEN on outage, transitions HALF-OPEN, and recovers CLOSED", () => {
    let state = createInitialState(PRESET_TOPOLOGIES[0]);
    const rng = makeDeterministicRng(11);

    // Order Service has circuitBreakerEnabled: true and points to Primary DB.
    state = applyChaosScenario(state, "kill_db");
    state = stepSimulation(state, 0.05, rng);
    expect(state.nodeMetrics.orders.circuitState).toBe("open");
    expect(state.nodeMetrics.orders.p95LatencyMs).toBe(2);
    expect(state.events.some((e) => e.message.includes("Circuit Breaker OPEN"))).toBe(true);

    // Clear fault and advance past open timer (5s) -> half_open -> closed (2s)
    state = applyChaosScenario(state, "clear");
    state = updateNode(state, "orders", { circuitBreakerEnabled: true });
    // Re-trip and test natural recovery
    state = applyChaosScenario(state, "kill_db");
    state = stepSimulation(state, 0.05, rng);
    expect(state.nodeMetrics.orders.circuitState).toBe("open");
    state = updateNode(state, "db", { fault: "none" });
    for (let i = 0; i < 60; i++) {
      state = stepSimulation(state, 0.1, rng);
    }
    expect(state.nodeMetrics.orders.circuitState).toBe("half_open");
    for (let i = 0; i < 30; i++) {
      state = stepSimulation(state, 0.1, rng);
    }
    expect(state.nodeMetrics.orders.circuitState).toBe("closed");
  });

  it("amplifies downstream traffic during retry storms", () => {
    const rng = makeDeterministicRng(5);
    let state = createInitialState(PRESET_TOPOLOGIES[0]);
    state = updateNode(state, "orders", { maxRetries: 3, circuitBreakerEnabled: false });
    state = updateNode(state, "db", { fault: "packet_loss" });
    state = stepSimulation(state, 0.05, rng);
    state = stepSimulation(state, 0.05, rng);
    expect(state.nodeMetrics.orders.retryAmplificationRps).toBeGreaterThan(0);
  });

  it("auto-scales HPA replicas up under heavy load and back down when traffic drops", () => {
    const rng = makeDeterministicRng(3);
    let state = createInitialState(PRESET_TOPOLOGIES[0]);
    state = updateNode(state, "catalog", {
      autoScale: true,
      replicas: 1,
      minReplicas: 1,
      maxReplicas: 6,
      capacityRps: 120,
    });
    state = { ...state, targetRps: 900 };
    for (let i = 0; i < 20; i++) {
      state = stepSimulation(state, 0.05, rng);
    }
    expect(state.nodes.find((n) => n.id === "catalog")?.replicas).toBeGreaterThan(1);
    expect(state.events.some((e) => e.message.includes("HPA scaled Catalog API up"))).toBe(true);

    state = { ...state, targetRps: 50 };
    for (let i = 0; i < 90; i++) {
      state = stepSimulation(state, 0.05, rng);
    }
    expect(state.nodes.find((n) => n.id === "catalog")?.replicas).toBe(1);
  });

  it("triggers instant 3x surge without mutating targetRps slider and clears cleanly", () => {
    let state = createInitialState(PRESET_TOPOLOGIES[0]);
    const originalTarget = state.targetRps;

    state = applyChaosScenario(state, "spike");
    expect(state.targetRps).toBe(originalTarget);
    expect(state.surgeRemainingSec).toBeGreaterThan(0);
    expect(state.globalMetrics.totalRps).toBe(originalTarget * 3);

    state = applyChaosScenario(state, "clear");
    expect(state.surgeRemainingSec).toBe(0);
    expect(state.latencySamples.length).toBe(0);
    expect(state.globalMetrics.slaStatus).toBe("PASSING");
    expect(state.nodes.every((n) => n.fault === "none")).toBe(true);
  });

  it("reduces downstream database load when cache hit rate is high", () => {
    const base = createInitialState(PRESET_TOPOLOGIES[0]);
    const dbLoadWithCache = base.nodeMetrics.db.currentRps;
    const flushed = applyChaosScenario(base, "flush_cache");
    const dbLoadFlushed = flushed.nodeMetrics.db.currentRps;
    expect(dbLoadFlushed).toBeGreaterThan(dbLoadWithCache);
  });
});

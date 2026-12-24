import { describe, expect, it } from "vitest";
import {
  classifyNodeHealth,
  classifySla,
  computeEffectiveRps,
  computeNodeErrorPercent,
  computeNodeLatency,
  percentile,
} from "../src/engine/metrics";
import type { SimNode } from "../src/engine/types";

const baseNode: SimNode = {
  id: "svc",
  kind: "service",
  label: "API",
  x: 0,
  y: 0,
  capacityRps: 200,
  baseLatencyMs: 25,
  replicas: 1,
  cacheHitRate: 0,
  errorRate: 0,
  fault: "none",
};

describe("metrics", () => {
  it("computes percentiles accurately including empty arrays", () => {
    expect(percentile([], 95)).toBe(0);
    expect(percentile([42], 50)).toBe(42);
    expect(percentile([10, 20, 30, 40, 50], 50)).toBe(30);
    expect(percentile([10, 20, 30, 40, 50], 95)).toBeCloseTo(48, 1);
  });

  it("models steady, spike, wave, and stress traffic patterns", () => {
    expect(computeEffectiveRps(400, "steady", 12)).toBe(400);
    expect(computeEffectiveRps(400, "spike", 7.0)).toBeCloseTo(1280, 1);
    expect(computeEffectiveRps(400, "spike", 2.0)).toBeCloseTo(340, 1);
    expect(computeEffectiveRps(400, "wave", 0)).toBeCloseTo(420, 1);
    expect(computeEffectiveRps(400, "stress", 0)).toBeCloseTo(320, 1);
    expect(computeEffectiveRps(400, "stress", 20)).toBeCloseTo(1120, 1);
  });

  it("applies non-linear latency saturation and latency spike fault", () => {
    const low = computeNodeLatency(baseNode, 0.3);
    const high = computeNodeLatency(baseNode, 1.2);
    expect(high).toBeGreaterThan(low * 3);

    const spiked = computeNodeLatency({ ...baseNode, fault: "latency_spike" }, 0.3);
    expect(spiked).toBeGreaterThanOrEqual(low + 320);

    expect(computeNodeLatency({ ...baseNode, fault: "outage" }, 0.5)).toBe(999);
  });

  it("computes error percentage under overload and faults", () => {
    expect(computeNodeErrorPercent(baseNode, 0.5)).toBe(0);
    expect(computeNodeErrorPercent(baseNode, 1.5)).toBeGreaterThan(20);
    expect(computeNodeErrorPercent({ ...baseNode, fault: "packet_loss" }, 0.2)).toBeCloseTo(35, 1);
    expect(computeNodeErrorPercent({ ...baseNode, fault: "outage" }, 0.2)).toBe(100);
  });

  it("classifies node health and SLA statuses", () => {
    expect(classifyNodeHealth(baseNode, 0.4, 0)).toBe("healthy");
    expect(classifyNodeHealth(baseNode, 0.82, 0)).toBe("degraded");
    expect(classifyNodeHealth(baseNode, 1.1, 0)).toBe("overloaded");
    expect(classifyNodeHealth({ ...baseNode, fault: "outage" }, 0, 100)).toBe("down");

    expect(classifySla(99.8, 80)).toBe("PASSING");
    expect(classifySla(97.5, 120)).toBe("DEGRADED");
    expect(classifySla(99.9, 250)).toBe("DEGRADED");
    expect(classifySla(92.0, 100)).toBe("BREACHED");
    expect(classifySla(99.9, 450)).toBe("BREACHED");
  });
});

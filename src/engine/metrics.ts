import type { HealthState, SimNode, SlaStatus, TrafficPattern } from "./types";

export function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const clamped = Math.max(0, Math.min(100, p));
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (clamped / 100) * (sorted.length - 1);
  const lower = Math.floor(rank);
  const upper = Math.ceil(rank);
  if (lower === upper) return sorted[lower];
  const weight = rank - lower;
  return sorted[lower] * (1 - weight) + sorted[upper] * weight;
}

export function computeEffectiveRps(
  baseRps: number,
  pattern: TrafficPattern,
  elapsedSec: number,
  surgeRemainingSec = 0,
): number {
  const safeBase = Math.max(0, baseRps);
  if (surgeRemainingSec > 0) {
    return safeBase * 3.0;
  }
  switch (pattern) {
    case "steady":
      return safeBase;
    case "spike": {
      const cycle = elapsedSec % 10;
      const inBurst = cycle >= 6.0 && cycle < 8.5;
      return inBurst ? safeBase * 3.0 : safeBase * 0.85;
    }
    case "wave": {
      const osc = Math.sin(elapsedSec * 0.75);
      return safeBase * (1.05 + 0.6 * osc);
    }
    case "stress": {
      const ramp = Math.min(1, Math.max(0, elapsedSec / 20));
      return safeBase * (0.8 + ramp * 2.0);
    }
  }
}

export function computeNodeEffectiveCapacity(node: SimNode): number {
  if (node.fault === "outage") return 0;
  return Math.max(1, node.capacityRps * Math.max(1, node.replicas));
}

export function computeNodeLatency(
  node: SimNode,
  utilization: number,
  circuitOpen = false,
): number {
  if (circuitOpen) return 2;
  if (node.fault === "outage") return 350;
  const u = Math.max(0, utilization);
  let latency: number;
  if (u <= 0.85) {
    latency = node.baseLatencyMs * (1 + 0.5 * u * u);
  } else {
    const excess = Math.min(1.4, u - 0.85);
    const knee = 1 + 0.5 * 0.85 * 0.85;
    latency = node.baseLatencyMs * (knee + excess * 4.5 + excess * excess * 8.0);
  }
  if (node.fault === "latency_spike") {
    latency += 320;
  }
  return Math.round(latency);
}

export function computeNodeErrorPercent(node: SimNode, utilization: number): number {
  if (node.fault === "outage") return 100;
  let err = node.errorRate * 100;
  if (utilization > 1.0) {
    err += Math.min(85, ((utilization - 1.0) / Math.max(0.2, utilization)) * 100);
  } else if (utilization > 0.92) {
    err += (utilization - 0.92) * 35;
  }
  if (node.fault === "packet_loss") {
    err += 35;
  }
  // Retries cushion small transient packet drops slightly (though amplify downstream load).
  if (node.maxRetries > 0 && node.fault === "packet_loss") {
    err = Math.max(4, err * Math.pow(0.75, node.maxRetries));
  }
  return Math.min(100, Math.round(err * 10) / 10);
}

export function classifyNodeHealth(
  node: SimNode,
  utilization: number,
  errorPercent: number,
): HealthState {
  if (node.fault === "outage") return "down";
  if (utilization > 1.0 || errorPercent >= 15) return "overloaded";
  if (utilization >= 0.78 || errorPercent >= 3 || node.fault !== "none") {
    return "degraded";
  }
  return "healthy";
}

export function classifySla(successRate: number, p95LatencyMs: number): SlaStatus {
  if (successRate < 95 || p95LatencyMs > 400) return "BREACHED";
  if (successRate < 99 || p95LatencyMs > 180) return "DEGRADED";
  return "PASSING";
}

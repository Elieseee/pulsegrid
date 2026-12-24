export type NodeKind =
  | "client"
  | "cdn"
  | "gateway"
  | "loadbalancer"
  | "service"
  | "cache"
  | "queue"
  | "database";

export type HealthState = "healthy" | "degraded" | "overloaded" | "down";

export type FaultType =
  | "none"
  | "outage"
  | "latency_spike"
  | "packet_loss"
  | "cache_flush";

export type TrafficPattern = "steady" | "spike" | "wave" | "stress";

export type SlaStatus = "PASSING" | "DEGRADED" | "BREACHED";

export type ChaosScenario = "kill_db" | "flush_cache" | "spike" | "clear";

export interface SimNode {
  id: string;
  kind: NodeKind;
  label: string;
  x: number;
  y: number;
  capacityRps: number;
  baseLatencyMs: number;
  replicas: number;
  cacheHitRate: number;
  errorRate: number;
  fault: FaultType;
}

export interface SimEdge {
  id: string;
  source: string;
  target: string;
  latencyMs: number;
}

export interface Packet {
  id: number;
  edgeId: string;
  sourceId: string;
  targetId: string;
  progress: number;
  status: "ok" | "cached" | "slow" | "error";
  accumulatedLatencyMs: number;
  hopCount: number;
}

export interface NodeRuntimeMetrics {
  currentRps: number;
  utilization: number;
  p95LatencyMs: number;
  errorPercent: number;
  queueDepth: number;
  health: HealthState;
  totalProcessed: number;
  totalErrors: number;
}

export interface TelemetryPoint {
  timestampSec: number;
  rps: number;
  p95LatencyMs: number;
  errorPercent: number;
  activePackets: number;
}

export interface GlobalMetrics {
  totalRps: number;
  successRate: number;
  errorRate: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  p99LatencyMs: number;
  activePackets: number;
  slaStatus: SlaStatus;
  bottleneckNodeId: string | null;
  bottleneckReason: string | null;
}

export interface SimulationState {
  nodes: SimNode[];
  edges: SimEdge[];
  packets: Packet[];
  nodeMetrics: Record<string, NodeRuntimeMetrics>;
  globalMetrics: GlobalMetrics;
  history: TelemetryPoint[];
  elapsedSec: number;
  targetRps: number;
  trafficPattern: TrafficPattern;
  nextPacketId: number;
  spawnAccumulator: number;
  rrCounters: Record<string, number>;
  latencyWindow: number[];
  completedInWindow: number;
  errorsInWindow: number;
  sampleAccumulatorSec: number;
}

export interface PresetTopology {
  id: string;
  name: string;
  description: string;
  defaultRps: number;
  nodes: SimNode[];
  edges: SimEdge[];
}

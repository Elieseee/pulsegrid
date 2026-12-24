import type { NodeKind, PresetTopology, SimNode } from "./types";

export interface NodeDefaultSpec {
  label: string;
  capacityRps: number;
  baseLatencyMs: number;
  replicas: number;
  cacheHitRate: number;
  color: string;
  shortCode: string;
}

export const NODE_DEFAULTS: Record<NodeKind, NodeDefaultSpec> = {
  client: {
    label: "Clients",
    capacityRps: 5000,
    baseLatencyMs: 8,
    replicas: 1,
    cacheHitRate: 0,
    color: "#38bdf8",
    shortCode: "CLI",
  },
  cdn: {
    label: "Edge CDN",
    capacityRps: 1800,
    baseLatencyMs: 12,
    replicas: 2,
    cacheHitRate: 0.42,
    color: "#22d3ee",
    shortCode: "CDN",
  },
  gateway: {
    label: "API Gateway",
    capacityRps: 900,
    baseLatencyMs: 16,
    replicas: 2,
    cacheHitRate: 0,
    color: "#818cf8",
    shortCode: "GW",
  },
  loadbalancer: {
    label: "Load Balancer",
    capacityRps: 1400,
    baseLatencyMs: 6,
    replicas: 2,
    cacheHitRate: 0,
    color: "#a78bfa",
    shortCode: "LB",
  },
  service: {
    label: "Microservice",
    capacityRps: 320,
    baseLatencyMs: 28,
    replicas: 2,
    cacheHitRate: 0,
    color: "#34d399",
    shortCode: "SVC",
  },
  cache: {
    label: "Redis Cache",
    capacityRps: 1200,
    baseLatencyMs: 4,
    replicas: 2,
    cacheHitRate: 0.68,
    color: "#f59e0b",
    shortCode: "MEM",
  },
  queue: {
    label: "Event Queue",
    capacityRps: 1100,
    baseLatencyMs: 14,
    replicas: 2,
    cacheHitRate: 0,
    color: "#fb923c",
    shortCode: "MQ",
  },
  database: {
    label: "Primary DB",
    capacityRps: 260,
    baseLatencyMs: 36,
    replicas: 1,
    cacheHitRate: 0,
    color: "#f43f5e",
    shortCode: "DB",
  },
};

export const NODE_KINDS: readonly NodeKind[] = [
  "client",
  "cdn",
  "gateway",
  "loadbalancer",
  "service",
  "cache",
  "queue",
  "database",
];

function makeNode(
  id: string,
  kind: NodeKind,
  label: string,
  x: number,
  y: number,
  overrides: Partial<SimNode> = {},
): SimNode {
  const def = NODE_DEFAULTS[kind];
  return {
    id,
    kind,
    label,
    x,
    y,
    capacityRps: overrides.capacityRps ?? def.capacityRps,
    baseLatencyMs: overrides.baseLatencyMs ?? def.baseLatencyMs,
    replicas: overrides.replicas ?? def.replicas,
    cacheHitRate: overrides.cacheHitRate ?? def.cacheHitRate,
    errorRate: overrides.errorRate ?? 0.002,
    fault: overrides.fault ?? "none",
  };
}

export const PRESET_TOPOLOGIES: readonly PresetTopology[] = [
  {
    id: "ecommerce-microservices",
    name: "E-Commerce Microservices",
    description:
      "Edge CDN, API Gateway, balanced Auth/Catalog/Order services, Redis cache, Kafka queue, and primary database.",
    defaultRps: 420,
    nodes: [
      makeNode("users", "client", "Web & Mobile", 70, 260),
      makeNode("cdn", "cdn", "Edge CDN", 210, 260, { cacheHitRate: 0.35 }),
      makeNode("gw", "gateway", "API Gateway", 355, 260, { capacityRps: 750 }),
      makeNode("lb", "loadbalancer", "Service LB", 495, 260, { capacityRps: 950 }),
      makeNode("auth", "service", "Auth Service", 640, 120, { capacityRps: 260, replicas: 2, baseLatencyMs: 22 }),
      makeNode("catalog", "service", "Catalog API", 640, 260, { capacityRps: 280, replicas: 2, baseLatencyMs: 26 }),
      makeNode("orders", "service", "Order Service", 640, 400, { capacityRps: 220, replicas: 2, baseLatencyMs: 38 }),
      makeNode("redis", "cache", "Redis Cache", 805, 165, { capacityRps: 900, cacheHitRate: 0.7 }),
      makeNode("db", "database", "Primary DB", 805, 300, { capacityRps: 240, baseLatencyMs: 42 }),
      makeNode("kafka", "queue", "Order Queue", 805, 435, { capacityRps: 850, baseLatencyMs: 12 }),
      makeNode("worker", "service", "Fulfillment", 955, 435, { capacityRps: 300, replicas: 1, baseLatencyMs: 32 }),
    ],
    edges: [
      { id: "e1", source: "users", target: "cdn", latencyMs: 14 },
      { id: "e2", source: "cdn", target: "gw", latencyMs: 8 },
      { id: "e3", source: "gw", target: "lb", latencyMs: 4 },
      { id: "e4", source: "lb", target: "auth", latencyMs: 5 },
      { id: "e5", source: "lb", target: "catalog", latencyMs: 5 },
      { id: "e6", source: "lb", target: "orders", latencyMs: 6 },
      { id: "e7", source: "auth", target: "redis", latencyMs: 3 },
      { id: "e8", source: "catalog", target: "redis", latencyMs: 3 },
      { id: "e9", source: "redis", target: "db", latencyMs: 5 },
      { id: "e10", source: "orders", target: "db", latencyMs: 6 },
      { id: "e11", source: "orders", target: "kafka", latencyMs: 5 },
      { id: "e12", source: "kafka", target: "worker", latencyMs: 9 },
    ],
  },
  {
    id: "ai-inference-pipeline",
    name: "AI Inference Pipeline",
    description:
      "Prompt gateway routing to semantic cache, RAG vector lookup, GPU inference pool, and async evaluation queue.",
    defaultRps: 260,
    nodes: [
      makeNode("sdk", "client", "SDK Clients", 75, 260),
      makeNode("gw", "gateway", "AI Gateway", 230, 260, { capacityRps: 600, baseLatencyMs: 14 }),
      makeNode("router", "loadbalancer", "Prompt Router", 390, 260, { capacityRps: 750 }),
      makeNode("semcache", "cache", "Semantic Cache", 560, 145, { capacityRps: 800, cacheHitRate: 0.58, baseLatencyMs: 6 }),
      makeNode("rag", "service", "RAG Retriever", 560, 365, { capacityRps: 240, replicas: 2, baseLatencyMs: 34 }),
      makeNode("vectordb", "database", "Vector DB", 735, 390, { capacityRps: 220, baseLatencyMs: 28 }),
      makeNode("llm", "service", "LLM GPU Pool", 735, 195, { capacityRps: 140, replicas: 2, baseLatencyMs: 95 }),
      makeNode("evalq", "queue", "Eval Queue", 900, 195, { capacityRps: 600, baseLatencyMs: 10 }),
      makeNode("analytics", "database", "Analytics DB", 900, 360, { capacityRps: 300, baseLatencyMs: 24 }),
    ],
    edges: [
      { id: "ai1", source: "sdk", target: "gw", latencyMs: 12 },
      { id: "ai2", source: "gw", target: "router", latencyMs: 5 },
      { id: "ai3", source: "router", target: "semcache", latencyMs: 4 },
      { id: "ai4", source: "router", target: "rag", latencyMs: 6 },
      { id: "ai5", source: "semcache", target: "llm", latencyMs: 6 },
      { id: "ai6", source: "rag", target: "vectordb", latencyMs: 7 },
      { id: "ai7", source: "rag", target: "llm", latencyMs: 8 },
      { id: "ai8", source: "llm", target: "evalq", latencyMs: 6 },
      { id: "ai9", source: "evalq", target: "analytics", latencyMs: 10 },
    ],
  },
  {
    id: "event-streaming",
    name: "High-Throughput Event Streaming",
    description:
      "IoT ingestion pipeline with partitioned load balancing, broker queue, stream aggregators, alerts, and time-series storage.",
    defaultRps: 680,
    nodes: [
      makeNode("iot", "client", "IoT Fleet", 75, 260),
      makeNode("ingest", "gateway", "Ingest Gateway", 230, 260, { capacityRps: 1100, baseLatencyMs: 10 }),
      makeNode("plb", "loadbalancer", "Partition LB", 390, 260, { capacityRps: 1300 }),
      makeNode("broker", "queue", "Stream Broker", 555, 260, { capacityRps: 1200, baseLatencyMs: 12 }),
      makeNode("agg", "service", "Aggregators", 725, 165, { capacityRps: 360, replicas: 2, baseLatencyMs: 22 }),
      makeNode("alerts", "service", "Alert Engine", 725, 360, { capacityRps: 310, replicas: 2, baseLatencyMs: 26 }),
      makeNode("hotcache", "cache", "Hot State", 895, 165, { capacityRps: 1000, cacheHitRate: 0.65 }),
      makeNode("tsdb", "database", "Time-Series DB", 895, 315, { capacityRps: 380, replicas: 2, baseLatencyMs: 24 }),
    ],
    edges: [
      { id: "ev1", source: "iot", target: "ingest", latencyMs: 10 },
      { id: "ev2", source: "ingest", target: "plb", latencyMs: 4 },
      { id: "ev3", source: "plb", target: "broker", latencyMs: 6 },
      { id: "ev4", source: "broker", target: "agg", latencyMs: 5 },
      { id: "ev5", source: "broker", target: "alerts", latencyMs: 6 },
      { id: "ev6", source: "agg", target: "hotcache", latencyMs: 4 },
      { id: "ev7", source: "hotcache", target: "tsdb", latencyMs: 5 },
      { id: "ev8", source: "alerts", target: "tsdb", latencyMs: 6 },
    ],
  },
  {
    id: "resilient-multi-az",
    name: "Resilient Multi-AZ Web App",
    description:
      "Redundant dual-AZ application clusters behind a global CDN and load balancer with Redis caching and read/write DB split.",
    defaultRps: 500,
    nodes: [
      makeNode("global", "client", "Global Users", 75, 260),
      makeNode("cdn", "cdn", "Global CDN", 225, 260, { cacheHitRate: 0.48, baseLatencyMs: 10 }),
      makeNode("lb", "loadbalancer", "Multi-AZ LB", 385, 260, { capacityRps: 1200 }),
      makeNode("az1", "service", "App Cluster AZ-1", 560, 160, { capacityRps: 240, replicas: 2, baseLatencyMs: 24 }),
      makeNode("az2", "service", "App Cluster AZ-2", 560, 360, { capacityRps: 240, replicas: 2, baseLatencyMs: 24 }),
      makeNode("cache", "cache", "Redis Cluster", 735, 260, { capacityRps: 950, cacheHitRate: 0.72 }),
      makeNode("replica", "database", "Read Replica", 900, 160, { capacityRps: 300, baseLatencyMs: 22 }),
      makeNode("primary", "database", "Primary DB", 900, 360, { capacityRps: 260, baseLatencyMs: 36 }),
    ],
    edges: [
      { id: "az_1", source: "global", target: "cdn", latencyMs: 11 },
      { id: "az_2", source: "cdn", target: "lb", latencyMs: 6 },
      { id: "az_3", source: "lb", target: "az1", latencyMs: 4 },
      { id: "az_4", source: "lb", target: "az2", latencyMs: 4 },
      { id: "az_5", source: "az1", target: "cache", latencyMs: 4 },
      { id: "az_6", source: "az2", target: "cache", latencyMs: 4 },
      { id: "az_7", source: "cache", target: "replica", latencyMs: 5 },
      { id: "az_8", source: "cache", target: "primary", latencyMs: 6 },
    ],
  },
];

export function getPresetById(id: string): PresetTopology {
  return PRESET_TOPOLOGIES.find((p) => p.id === id) ?? PRESET_TOPOLOGIES[0];
}

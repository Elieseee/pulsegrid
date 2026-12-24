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
    baseLatencyMs: 6,
    replicas: 1,
    cacheHitRate: 0,
    color: "#38bdf8",
    shortCode: "CLI",
  },
  cdn: {
    label: "Edge CDN",
    capacityRps: 1800,
    baseLatencyMs: 10,
    replicas: 2,
    cacheHitRate: 0.42,
    color: "#22d3ee",
    shortCode: "CDN",
  },
  gateway: {
    label: "API Gateway",
    capacityRps: 900,
    baseLatencyMs: 12,
    replicas: 2,
    cacheHitRate: 0,
    color: "#818cf8",
    shortCode: "GW",
  },
  loadbalancer: {
    label: "Load Balancer",
    capacityRps: 1400,
    baseLatencyMs: 4,
    replicas: 2,
    cacheHitRate: 0,
    color: "#a78bfa",
    shortCode: "LB",
  },
  service: {
    label: "Microservice",
    capacityRps: 320,
    baseLatencyMs: 18,
    replicas: 2,
    cacheHitRate: 0,
    color: "#34d399",
    shortCode: "SVC",
  },
  cache: {
    label: "Redis Cache",
    capacityRps: 1200,
    baseLatencyMs: 3,
    replicas: 2,
    cacheHitRate: 0.68,
    color: "#f59e0b",
    shortCode: "MEM",
  },
  queue: {
    label: "Event Queue",
    capacityRps: 1100,
    baseLatencyMs: 10,
    replicas: 2,
    cacheHitRate: 0,
    color: "#fb923c",
    shortCode: "MQ",
  },
  database: {
    label: "Primary DB",
    capacityRps: 260,
    baseLatencyMs: 24,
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
  const replicas = overrides.replicas ?? def.replicas;
  return {
    id,
    kind,
    label,
    x,
    y,
    capacityRps: overrides.capacityRps ?? def.capacityRps,
    baseLatencyMs: overrides.baseLatencyMs ?? def.baseLatencyMs,
    replicas,
    cacheHitRate: overrides.cacheHitRate ?? def.cacheHitRate,
    errorRate: overrides.errorRate ?? 0.002,
    fault: overrides.fault ?? "none",
    circuitBreakerEnabled: overrides.circuitBreakerEnabled ?? false,
    maxRetries: overrides.maxRetries ?? 0,
    autoScale: overrides.autoScale ?? false,
    minReplicas: overrides.minReplicas ?? Math.max(1, replicas),
    maxReplicas: overrides.maxReplicas ?? Math.max(6, replicas + 3),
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
      makeNode("cdn", "cdn", "Edge CDN", 215, 260, { cacheHitRate: 0.35 }),
      makeNode("gw", "gateway", "API Gateway", 360, 260, {
        capacityRps: 750,
        circuitBreakerEnabled: true,
      }),
      makeNode("lb", "loadbalancer", "Service LB", 505, 260, { capacityRps: 950 }),
      makeNode("auth", "service", "Auth Service", 655, 125, {
        capacityRps: 260,
        replicas: 2,
        baseLatencyMs: 14,
      }),
      makeNode("catalog", "service", "Catalog API", 655, 260, {
        capacityRps: 240,
        replicas: 2,
        baseLatencyMs: 16,
        autoScale: true,
      }),
      makeNode("orders", "service", "Order Service", 655, 395, {
        capacityRps: 220,
        replicas: 2,
        baseLatencyMs: 22,
        circuitBreakerEnabled: true,
        maxRetries: 1,
      }),
      makeNode("redis", "cache", "Redis Cache", 815, 155, {
        capacityRps: 900,
        cacheHitRate: 0.72,
      }),
      makeNode("kafka", "queue", "Order Queue", 815, 425, {
        capacityRps: 850,
        baseLatencyMs: 9,
      }),
      makeNode("db", "database", "Primary DB", 975, 255, {
        capacityRps: 240,
        baseLatencyMs: 26,
      }),
      makeNode("worker", "service", "Fulfillment", 975, 425, {
        capacityRps: 300,
        replicas: 1,
        baseLatencyMs: 20,
      }),
    ],
    edges: [
      { id: "e1", source: "users", target: "cdn", latencyMs: 8 },
      { id: "e2", source: "cdn", target: "gw", latencyMs: 5 },
      { id: "e3", source: "gw", target: "lb", latencyMs: 3 },
      { id: "e4", source: "lb", target: "auth", latencyMs: 3 },
      { id: "e5", source: "lb", target: "catalog", latencyMs: 3 },
      { id: "e6", source: "lb", target: "orders", latencyMs: 4 },
      { id: "e7", source: "auth", target: "redis", latencyMs: 2 },
      { id: "e8", source: "catalog", target: "redis", latencyMs: 2 },
      { id: "e9", source: "redis", target: "db", latencyMs: 4 },
      { id: "e10", source: "orders", target: "db", latencyMs: 5 },
      { id: "e11", source: "orders", target: "kafka", latencyMs: 4 },
      { id: "e12", source: "kafka", target: "worker", latencyMs: 6 },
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
      makeNode("gw", "gateway", "AI Gateway", 230, 260, {
        capacityRps: 600,
        baseLatencyMs: 10,
      }),
      makeNode("router", "loadbalancer", "Prompt Router", 390, 260, {
        capacityRps: 750,
        circuitBreakerEnabled: true,
      }),
      makeNode("semcache", "cache", "Semantic Cache", 560, 145, {
        capacityRps: 800,
        cacheHitRate: 0.6,
        baseLatencyMs: 5,
      }),
      makeNode("rag", "service", "RAG Retriever", 560, 365, {
        capacityRps: 240,
        replicas: 2,
        baseLatencyMs: 20,
        maxRetries: 1,
      }),
      makeNode("vectordb", "database", "Vector DB", 740, 395, {
        capacityRps: 220,
        baseLatencyMs: 18,
      }),
      makeNode("llm", "service", "LLM GPU Pool", 740, 195, {
        capacityRps: 140,
        replicas: 2,
        baseLatencyMs: 52,
        autoScale: true,
        maxReplicas: 6,
      }),
      makeNode("evalq", "queue", "Eval Queue", 910, 195, {
        capacityRps: 600,
        baseLatencyMs: 8,
      }),
      makeNode("analytics", "database", "Analytics DB", 910, 365, {
        capacityRps: 300,
        baseLatencyMs: 16,
      }),
    ],
    edges: [
      { id: "ai1", source: "sdk", target: "gw", latencyMs: 8 },
      { id: "ai2", source: "gw", target: "router", latencyMs: 4 },
      { id: "ai3", source: "router", target: "semcache", latencyMs: 3 },
      { id: "ai4", source: "router", target: "rag", latencyMs: 4 },
      { id: "ai5", source: "semcache", target: "llm", latencyMs: 5 },
      { id: "ai6", source: "rag", target: "vectordb", latencyMs: 5 },
      { id: "ai7", source: "rag", target: "llm", latencyMs: 6 },
      { id: "ai8", source: "llm", target: "evalq", latencyMs: 4 },
      { id: "ai9", source: "evalq", target: "analytics", latencyMs: 6 },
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
      makeNode("ingest", "gateway", "Ingest Gateway", 230, 260, {
        capacityRps: 1100,
        baseLatencyMs: 8,
      }),
      makeNode("plb", "loadbalancer", "Partition LB", 390, 260, { capacityRps: 1300 }),
      makeNode("broker", "queue", "Stream Broker", 555, 260, {
        capacityRps: 1200,
        baseLatencyMs: 8,
      }),
      makeNode("agg", "service", "Aggregators", 725, 165, {
        capacityRps: 340,
        replicas: 2,
        baseLatencyMs: 14,
        autoScale: true,
      }),
      makeNode("alerts", "service", "Alert Engine", 725, 360, {
        capacityRps: 310,
        replicas: 2,
        baseLatencyMs: 16,
        circuitBreakerEnabled: true,
      }),
      makeNode("hotcache", "cache", "Hot State", 895, 165, {
        capacityRps: 1000,
        cacheHitRate: 0.65,
      }),
      makeNode("tsdb", "database", "Time-Series DB", 895, 325, {
        capacityRps: 380,
        replicas: 2,
        baseLatencyMs: 18,
      }),
    ],
    edges: [
      { id: "ev1", source: "iot", target: "ingest", latencyMs: 7 },
      { id: "ev2", source: "ingest", target: "plb", latencyMs: 3 },
      { id: "ev3", source: "plb", target: "broker", latencyMs: 4 },
      { id: "ev4", source: "broker", target: "agg", latencyMs: 4 },
      { id: "ev5", source: "broker", target: "alerts", latencyMs: 4 },
      { id: "ev6", source: "agg", target: "hotcache", latencyMs: 3 },
      { id: "ev7", source: "hotcache", target: "tsdb", latencyMs: 4 },
      { id: "ev8", source: "alerts", target: "tsdb", latencyMs: 5 },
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
      makeNode("cdn", "cdn", "Global CDN", 225, 260, {
        cacheHitRate: 0.48,
        baseLatencyMs: 8,
      }),
      makeNode("lb", "loadbalancer", "Multi-AZ LB", 385, 260, {
        capacityRps: 1200,
        circuitBreakerEnabled: true,
      }),
      makeNode("az1", "service", "App Cluster AZ-1", 560, 160, {
        capacityRps: 220,
        replicas: 2,
        baseLatencyMs: 16,
        autoScale: true,
      }),
      makeNode("az2", "service", "App Cluster AZ-2", 560, 360, {
        capacityRps: 220,
        replicas: 2,
        baseLatencyMs: 16,
        autoScale: true,
      }),
      makeNode("cache", "cache", "Redis Cluster", 735, 260, {
        capacityRps: 950,
        cacheHitRate: 0.72,
      }),
      makeNode("replica", "database", "Read Replica", 900, 160, {
        capacityRps: 300,
        baseLatencyMs: 14,
      }),
      makeNode("primary", "database", "Primary DB", 900, 360, {
        capacityRps: 260,
        baseLatencyMs: 22,
      }),
    ],
    edges: [
      { id: "az_1", source: "global", target: "cdn", latencyMs: 7 },
      { id: "az_2", source: "cdn", target: "lb", latencyMs: 4 },
      { id: "az_3", source: "lb", target: "az1", latencyMs: 3 },
      { id: "az_4", source: "lb", target: "az2", latencyMs: 3 },
      { id: "az_5", source: "az1", target: "cache", latencyMs: 3 },
      { id: "az_6", source: "az2", target: "cache", latencyMs: 3 },
      { id: "az_7", source: "cache", target: "replica", latencyMs: 4 },
      { id: "az_8", source: "cache", target: "primary", latencyMs: 5 },
    ],
  },
];

export function getPresetById(id: string): PresetTopology {
  return PRESET_TOPOLOGIES.find((p) => p.id === id) ?? PRESET_TOPOLOGIES[0];
}

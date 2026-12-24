import type { NodeKind, NodeRuntimeMetrics, SimEdge, SimNode } from "./types";

const VALID_KINDS = new Set<NodeKind>([
  "client",
  "cdn",
  "gateway",
  "loadbalancer",
  "service",
  "cache",
  "queue",
  "database",
]);

function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]/g, "_");
  return /^[0-9]/.test(cleaned) ? `n_${cleaned}` : cleaned || "node";
}

function escapeLabel(text: string): string {
  return text.replace(/"/g, "'").replace(/[\r\n]+/g, " ");
}

export function exportTopologyJson(
  nodes: readonly SimNode[],
  edges: readonly SimEdge[],
  name = "PulseGrid Topology",
): string {
  return JSON.stringify(
    {
      version: "2.0",
      name,
      nodes,
      edges,
    },
    null,
    2,
  );
}

function parseNode(item: unknown, idx: number): SimNode {
  if (!item || typeof item !== "object") {
    throw new Error(`Node at index ${idx} must be an object.`);
  }
  const n = item as Record<string, unknown>;
  if (typeof n.id !== "string" || !n.id.trim()) {
    throw new Error(`Node at index ${idx} is missing a valid string 'id'.`);
  }
  if (typeof n.kind !== "string" || !VALID_KINDS.has(n.kind as NodeKind)) {
    throw new Error(`Node '${n.id}' has unsupported kind '${String(n.kind)}'.`);
  }
  const replicas = typeof n.replicas === "number" && n.replicas >= 1 ? Math.round(n.replicas) : 1;
  return {
    id: n.id,
    kind: n.kind as NodeKind,
    label: typeof n.label === "string" && n.label.trim() ? n.label : n.id,
    x: typeof n.x === "number" ? n.x : 120 + (idx % 5) * 160,
    y: typeof n.y === "number" ? n.y : 160 + Math.floor(idx / 5) * 140,
    capacityRps: typeof n.capacityRps === "number" && n.capacityRps > 0 ? n.capacityRps : 300,
    baseLatencyMs: typeof n.baseLatencyMs === "number" && n.baseLatencyMs >= 0 ? n.baseLatencyMs : 20,
    replicas,
    cacheHitRate: typeof n.cacheHitRate === "number" ? Math.max(0, Math.min(0.95, n.cacheHitRate)) : 0,
    errorRate: typeof n.errorRate === "number" ? Math.max(0, Math.min(1, n.errorRate)) : 0.002,
    fault:
      n.fault === "outage" ||
      n.fault === "latency_spike" ||
      n.fault === "packet_loss" ||
      n.fault === "cache_flush"
        ? n.fault
        : "none",
    circuitBreakerEnabled: Boolean(n.circuitBreakerEnabled),
    maxRetries:
      typeof n.maxRetries === "number" ? Math.max(0, Math.min(3, Math.round(n.maxRetries))) : 0,
    autoScale: Boolean(n.autoScale),
    minReplicas:
      typeof n.minReplicas === "number" && n.minReplicas >= 1 ? Math.round(n.minReplicas) : replicas,
    maxReplicas:
      typeof n.maxReplicas === "number" && n.maxReplicas >= 1
        ? Math.max(replicas, Math.round(n.maxReplicas))
        : Math.max(6, replicas + 3),
  };
}

function parseEdge(item: unknown, idx: number, nodeIds: Set<string>): SimEdge {
  if (!item || typeof item !== "object") {
    throw new Error(`Edge at index ${idx} must be an object.`);
  }
  const e = item as Record<string, unknown>;
  if (typeof e.source !== "string" || typeof e.target !== "string") {
    throw new Error(`Edge at index ${idx} must define string 'source' and 'target'.`);
  }
  if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) {
    throw new Error(`Edge '${e.source} -> ${e.target}' references an unknown node ID.`);
  }
  return {
    id: typeof e.id === "string" && e.id.trim() ? e.id : `e-${e.source}-${e.target}-${idx}`,
    source: e.source,
    target: e.target,
    latencyMs: typeof e.latencyMs === "number" && e.latencyMs >= 0 ? e.latencyMs : 5,
  };
}

export function importTopologyJson(raw: string): { nodes: SimNode[]; edges: SimEdge[] } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("Invalid JSON syntax.");
  }

  if (!parsed || typeof parsed !== "object") {
    throw new Error("Topology JSON must be an object.");
  }

  const obj = parsed as Record<string, unknown>;
  if (!Array.isArray(obj.nodes) || !Array.isArray(obj.edges)) {
    throw new Error("Topology JSON must include 'nodes' and 'edges' arrays.");
  }

  const nodes = obj.nodes.map((item, idx) => parseNode(item, idx));
  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges = obj.edges.map((item, idx) => parseEdge(item, idx, nodeIds));

  return { nodes, edges };
}

function utf8ToBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToUtf8(b64url: string): string {
  const padded = b64url.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + "=".repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export function encodeTopologyToHash(
  nodes: readonly SimNode[],
  edges: readonly SimEdge[],
  targetRps: number,
): string {
  const payload = JSON.stringify({ targetRps, nodes, edges });
  return `#topo=${utf8ToBase64Url(payload)}`;
}

export function decodeTopologyFromHash(
  hash: string,
): { nodes: SimNode[]; edges: SimEdge[]; targetRps: number } | null {
  if (!hash || !hash.includes("topo=")) return null;
  try {
    const rawParam = hash.split("topo=")[1].split("&")[0];
    const json = base64UrlToUtf8(rawParam);
    const parsedObj = JSON.parse(json) as Record<string, unknown>;
    const { nodes, edges } = importTopologyJson(json);
    const targetRps =
      typeof parsedObj.targetRps === "number" && parsedObj.targetRps >= 50
        ? Math.min(2000, Math.round(parsedObj.targetRps))
        : 420;
    return { nodes, edges, targetRps };
  } catch {
    return null;
  }
}

export function exportMermaidDiagram(
  nodes: readonly SimNode[],
  edges: readonly SimEdge[],
  nodeMetrics?: Record<string, NodeRuntimeMetrics>,
): string {
  const lines: string[] = ["flowchart LR"];
  for (const node of nodes) {
    const id = sanitizeId(node.id);
    const metric = nodeMetrics?.[node.id];
    const healthSuffix = metric ? ` | ${metric.health.toUpperCase()}` : "";
    const cbSuffix = metric?.circuitState === "open" ? " | CB OPEN" : "";
    const repSuffix = node.replicas > 1 ? ` x${node.replicas}` : "";
    const label = escapeLabel(
      `${node.label} (${node.kind.toUpperCase()}${repSuffix}, ${node.capacityRps * node.replicas} rps${healthSuffix}${cbSuffix})`,
    );
    lines.push(`    ${id}["${label}"]`);
  }

  for (const edge of edges) {
    const src = sanitizeId(edge.source);
    const dst = sanitizeId(edge.target);
    lines.push(`    ${src} -->|${edge.latencyMs}ms| ${dst}`);
  }

  return lines.join("\n") + "\n";
}

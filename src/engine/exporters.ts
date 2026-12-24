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
      version: "1.0",
      name,
      nodes,
      edges,
    },
    null,
    2,
  );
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

  const nodes: SimNode[] = obj.nodes.map((item, idx) => {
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
    return {
      id: n.id,
      kind: n.kind as NodeKind,
      label: typeof n.label === "string" && n.label.trim() ? n.label : n.id,
      x: typeof n.x === "number" ? n.x : 120 + (idx % 5) * 160,
      y: typeof n.y === "number" ? n.y : 160 + Math.floor(idx / 5) * 140,
      capacityRps: typeof n.capacityRps === "number" && n.capacityRps > 0 ? n.capacityRps : 300,
      baseLatencyMs: typeof n.baseLatencyMs === "number" && n.baseLatencyMs >= 0 ? n.baseLatencyMs : 20,
      replicas: typeof n.replicas === "number" && n.replicas >= 1 ? Math.round(n.replicas) : 1,
      cacheHitRate: typeof n.cacheHitRate === "number" ? Math.max(0, Math.min(0.95, n.cacheHitRate)) : 0,
      errorRate: typeof n.errorRate === "number" ? Math.max(0, Math.min(1, n.errorRate)) : 0.002,
      fault:
        n.fault === "outage" ||
        n.fault === "latency_spike" ||
        n.fault === "packet_loss" ||
        n.fault === "cache_flush"
          ? n.fault
          : "none",
    };
  });

  const nodeIds = new Set(nodes.map((n) => n.id));
  const edges: SimEdge[] = obj.edges.map((item, idx) => {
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
  });

  return { nodes, edges };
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
    const label = escapeLabel(
      `${node.label} (${node.kind.toUpperCase()}, ${node.capacityRps * node.replicas} rps${healthSuffix})`,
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

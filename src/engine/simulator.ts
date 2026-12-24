import {
  classifyNodeHealth,
  classifySla,
  computeEffectiveRps,
  computeNodeEffectiveCapacity,
  computeNodeErrorPercent,
  computeNodeLatency,
  percentile,
} from "./metrics";
import { NODE_DEFAULTS } from "./presets";
import type {
  ChaosScenario,
  FaultType,
  GlobalMetrics,
  NodeKind,
  NodeRuntimeMetrics,
  Packet,
  PresetTopology,
  SimEdge,
  SimNode,
  SimulationState,
  TelemetryPoint,
} from "./types";

const MAX_VISUAL_PACKETS = 140;
const MAX_LATENCY_WINDOW = 300;
const MAX_HISTORY_POINTS = 60;
const SAMPLE_INTERVAL_SEC = 0.25;

function cloneNodes(nodes: readonly SimNode[]): SimNode[] {
  return nodes.map((n) => ({ ...n }));
}

function cloneEdges(edges: readonly SimEdge[]): SimEdge[] {
  return edges.map((e) => ({ ...e }));
}

function buildEmptyNodeMetrics(nodes: readonly SimNode[]): Record<string, NodeRuntimeMetrics> {
  const map: Record<string, NodeRuntimeMetrics> = {};
  for (const node of nodes) {
    map[node.id] = {
      currentRps: 0,
      utilization: 0,
      p95LatencyMs: node.fault === "outage" ? 999 : node.baseLatencyMs,
      errorPercent: node.fault === "outage" ? 100 : 0,
      queueDepth: 0,
      health: node.fault === "outage" ? "down" : "healthy",
      totalProcessed: 0,
      totalErrors: 0,
    };
  }
  return map;
}

function emptyGlobalMetrics(): GlobalMetrics {
  return {
    totalRps: 0,
    successRate: 100,
    errorRate: 0,
    p50LatencyMs: 0,
    p95LatencyMs: 0,
    p99LatencyMs: 0,
    activePackets: 0,
    slaStatus: "PASSING",
    bottleneckNodeId: null,
    bottleneckReason: null,
  };
}

export function createInitialState(preset: PresetTopology): SimulationState {
  const nodes = cloneNodes(preset.nodes);
  const edges = cloneEdges(preset.edges);
  const state: SimulationState = {
    nodes,
    edges,
    packets: [],
    nodeMetrics: buildEmptyNodeMetrics(nodes),
    globalMetrics: emptyGlobalMetrics(),
    history: [],
    elapsedSec: 0,
    targetRps: preset.defaultRps,
    trafficPattern: "steady",
    nextPacketId: 1,
    spawnAccumulator: 0,
    rrCounters: {},
    latencyWindow: [],
    completedInWindow: 0,
    errorsInWindow: 0,
    sampleAccumulatorSec: 0,
  };
  return evaluateFlowMetrics(state, 0);
}

function effectiveCacheHitRate(node: SimNode): number {
  if (node.kind !== "cache" && node.kind !== "cdn") return 0;
  if (node.fault === "cache_flush" || node.fault === "outage") return 0;
  return Math.max(0, Math.min(0.95, node.cacheHitRate));
}

function buildOutgoingMap(edges: readonly SimEdge[]): Map<string, SimEdge[]> {
  const outgoing = new Map<string, SimEdge[]>();
  for (const edge of edges) {
    const list = outgoing.get(edge.source) ?? [];
    list.push(edge);
    outgoing.set(edge.source, list);
  }
  return outgoing;
}

function computeNodeLoads(
  nodes: readonly SimNode[],
  edges: readonly SimEdge[],
  effectiveRps: number,
): Map<string, number> {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const outgoing = buildOutgoingMap(edges);
  const loads = new Map<string, number>();
  for (const node of nodes) loads.set(node.id, 0);

  const clients = nodes.filter((n) => n.kind === "client");
  if (clients.length === 0) return loads;

  const perClient = effectiveRps / clients.length;
  // Iterative DAG propagation bounded to prevent infinite cycles in user-wired loops.
  const queue: Array<{ id: string; rps: number; depth: number }> = clients.map((c) => ({
    id: c.id,
    rps: perClient,
    depth: 0,
  }));

  while (queue.length > 0) {
    const item = queue.shift();
    if (!item || item.rps < 0.5 || item.depth > 10) continue;
    const node = nodeById.get(item.id);
    if (!node) continue;

    loads.set(node.id, (loads.get(node.id) ?? 0) + item.rps);
    if (node.fault === "outage") continue;

    const hitRate = effectiveCacheHitRate(node);
    const forwarded = item.rps * (1 - hitRate);
    if (forwarded < 0.5) continue;

    const outs = outgoing.get(node.id) ?? [];
    if (outs.length === 0) continue;

    const activeOuts = outs.filter((e) => {
      const target = nodeById.get(e.target);
      return target !== undefined;
    });
    if (activeOuts.length === 0) continue;

    const splitRps = forwarded / activeOuts.length;
    for (const edge of activeOuts) {
      queue.push({ id: edge.target, rps: splitRps, depth: item.depth + 1 });
    }
  }

  return loads;
}

function evaluateFlowMetrics(state: SimulationState, dtSec: number): SimulationState {
  const effectiveRps = computeEffectiveRps(
    state.targetRps,
    state.trafficPattern,
    state.elapsedSec,
  );
  const loads = computeNodeLoads(state.nodes, state.edges, effectiveRps);

  const nextMetrics: Record<string, NodeRuntimeMetrics> = {};
  let bottleneckNodeId: string | null = null;
  let bottleneckScore = 0;
  let bottleneckReason: string | null = null;

  for (const node of state.nodes) {
    const prev = state.nodeMetrics[node.id];
    const currentRps = Math.round(loads.get(node.id) ?? 0);
    const effectiveCap = computeNodeEffectiveCapacity(node);
    const utilization =
      node.fault === "outage"
        ? 0
        : effectiveCap > 0
          ? currentRps / effectiveCap
          : 2;
    const errorPercent = computeNodeErrorPercent(node, utilization);
    const p95LatencyMs = computeNodeLatency(node, utilization);
    const health = classifyNodeHealth(node, utilization, errorPercent);
    const queueDepth =
      node.kind === "queue" || utilization > 0.85
        ? Math.max(0, Math.round((utilization - 0.7) * currentRps * 0.15))
        : 0;

    const processedDelta = currentRps * dtSec;
    const errorsDelta = processedDelta * (errorPercent / 100);

    nextMetrics[node.id] = {
      currentRps,
      utilization: Math.round(utilization * 1000) / 1000,
      p95LatencyMs,
      errorPercent,
      queueDepth,
      health,
      totalProcessed: (prev?.totalProcessed ?? 0) + processedDelta,
      totalErrors: (prev?.totalErrors ?? 0) + errorsDelta,
    };

    if (node.kind !== "client") {
      const score =
        node.fault === "outage"
          ? 100
          : utilization * 10 + (node.fault === "latency_spike" ? 6 : 0) + errorPercent * 0.2;
      if (score > bottleneckScore && (health !== "healthy" || utilization >= 0.65)) {
        bottleneckScore = score;
        bottleneckNodeId = node.id;
        if (node.fault === "outage") {
          bottleneckReason = `${node.label} is DOWN (outage injected)`;
        } else if (utilization > 1.0) {
          bottleneckReason = `${node.label} overloaded (${Math.round(utilization * 100)}% capacity)`;
        } else if (node.fault === "latency_spike") {
          bottleneckReason = `${node.label} experiencing latency spike (${p95LatencyMs} ms)`;
        } else if (node.fault === "packet_loss") {
          bottleneckReason = `${node.label} dropping packets (${errorPercent.toFixed(1)}% errors)`;
        } else {
          bottleneckReason = `${node.label} nearing saturation (${Math.round(utilization * 100)}%)`;
        }
      }
    }
  }

  const p50 =
    state.latencyWindow.length > 0 ? Math.round(percentile(state.latencyWindow, 50)) : 28;
  const p95 =
    state.latencyWindow.length > 0 ? Math.round(percentile(state.latencyWindow, 95)) : 65;
  const p99 =
    state.latencyWindow.length > 0 ? Math.round(percentile(state.latencyWindow, 99)) : 95;

  // Blend instantaneous structural error risk with sampled packet outcomes for responsive UI.
  let maxCriticalErr = 0;
  for (const node of state.nodes) {
    const m = nextMetrics[node.id];
    if (m.currentRps > 0 && m.errorPercent > maxCriticalErr) {
      maxCriticalErr = m.errorPercent;
    }
  }
  const sampledErrRate =
    state.completedInWindow + state.errorsInWindow > 0
      ? (state.errorsInWindow / (state.completedInWindow + state.errorsInWindow)) * 100
      : 0;
  const errorRate = Math.min(
    100,
    Math.round(Math.max(sampledErrRate, maxCriticalErr * 0.65) * 10) / 10,
  );
  const successRate = Math.max(0, Math.round((100 - errorRate) * 10) / 10);

  const globalMetrics: GlobalMetrics = {
    totalRps: Math.round(effectiveRps),
    successRate,
    errorRate,
    p50LatencyMs: p50,
    p95LatencyMs: p95,
    p99LatencyMs: p99,
    activePackets: state.packets.length,
    slaStatus: classifySla(successRate, p95),
    bottleneckNodeId,
    bottleneckReason,
  };

  return {
    ...state,
    nodeMetrics: nextMetrics,
    globalMetrics,
  };
}

export function stepSimulation(
  state: SimulationState,
  dtSec: number,
  rng: () => number = Math.random,
): SimulationState {
  const safeDt = Math.max(0, Math.min(0.1, dtSec));
  if (safeDt === 0) return state;

  const elapsedSec = state.elapsedSec + safeDt;
  const evaluated = evaluateFlowMetrics({ ...state, elapsedSec }, safeDt);
  const nodeById = new Map(evaluated.nodes.map((n) => [n.id, n]));
  const outgoing = buildOutgoingMap(evaluated.edges);

  let nextPacketId = evaluated.nextPacketId;
  const rrCounters: Record<string, number> = { ...evaluated.rrCounters };
  const nextPackets: Packet[] = [];
  const latencyWindow = [...evaluated.latencyWindow];
  let completedInWindow = evaluated.completedInWindow;
  let errorsInWindow = evaluated.errorsInWindow;

  // Advance existing packets
  for (const pkt of evaluated.packets) {
    const edge = evaluated.edges.find((e) => e.id === pkt.edgeId);
    if (!edge) continue;
    const speed = pkt.status === "slow" ? 0.85 : pkt.status === "error" ? 1.5 : 1.35;
    const nextProgress = pkt.progress + safeDt * speed;

    if (nextProgress < 1) {
      nextPackets.push({ ...pkt, progress: nextProgress });
      continue;
    }

    const target = nodeById.get(pkt.targetId);
    if (!target) {
      completedInWindow += 1;
      latencyWindow.push(pkt.accumulatedLatencyMs);
      continue;
    }

    const tm = evaluated.nodeMetrics[target.id];
    const totalLatency = pkt.accumulatedLatencyMs + edge.latencyMs + tm.p95LatencyMs;

    if (target.fault === "outage") {
      errorsInWindow += 1;
      latencyWindow.push(totalLatency);
      continue;
    }

    const dropRoll = rng() * 100;
    if (dropRoll < tm.errorPercent) {
      errorsInWindow += 1;
      latencyWindow.push(totalLatency);
      continue;
    }

    const hitRate = effectiveCacheHitRate(target);
    if (hitRate > 0 && rng() < hitRate) {
      completedInWindow += 1;
      latencyWindow.push(totalLatency * 0.45);
      continue;
    }

    const outs = outgoing.get(target.id) ?? [];
    if (outs.length === 0 || pkt.hopCount >= 9) {
      completedInWindow += 1;
      latencyWindow.push(totalLatency);
      continue;
    }

    // Load balancers use deterministic round-robin; others pick random downstream edge.
    let chosenEdge: SimEdge;
    if (target.kind === "loadbalancer") {
      const idx = (rrCounters[target.id] ?? 0) % outs.length;
      rrCounters[target.id] = idx + 1;
      chosenEdge = outs[idx];
    } else {
      const idx = Math.floor(rng() * outs.length) % outs.length;
      chosenEdge = outs[idx];
    }

    const nextTarget = nodeById.get(chosenEdge.target);
    const nextStatus: Packet["status"] =
      nextTarget?.fault === "outage" || nextTarget?.fault === "packet_loss"
        ? "error"
        : tm.p95LatencyMs > 110 || target.fault === "latency_spike"
          ? "slow"
          : hitRate > 0
            ? "cached"
            : "ok";

    if (nextPackets.length < MAX_VISUAL_PACKETS) {
      nextPackets.push({
        id: nextPacketId++,
        edgeId: chosenEdge.id,
        sourceId: chosenEdge.source,
        targetId: chosenEdge.target,
        progress: 0,
        status: nextStatus,
        accumulatedLatencyMs: totalLatency,
        hopCount: pkt.hopCount + 1,
      });
    } else {
      completedInWindow += 1;
      latencyWindow.push(totalLatency);
    }
  }

  // Spawn visual packets from client nodes proportional to effective RPS
  const visualSpawnRate = Math.min(28, Math.max(2, evaluated.globalMetrics.totalRps / 35));
  let spawnAccumulator = evaluated.spawnAccumulator + visualSpawnRate * safeDt;
  const clients = evaluated.nodes.filter((n) => n.kind === "client");

  while (spawnAccumulator >= 1 && nextPackets.length < MAX_VISUAL_PACKETS && clients.length > 0) {
    spawnAccumulator -= 1;
    const client = clients[Math.floor(rng() * clients.length) % clients.length];
    const outs = outgoing.get(client.id) ?? [];
    if (outs.length === 0) break;
    const edge = outs[Math.floor(rng() * outs.length) % outs.length];
    const target = nodeById.get(edge.target);
    nextPackets.push({
      id: nextPacketId++,
      edgeId: edge.id,
      sourceId: edge.source,
      targetId: edge.target,
      progress: 0,
      status: target?.fault === "outage" ? "error" : "ok",
      accumulatedLatencyMs: client.baseLatencyMs,
      hopCount: 1,
    });
  }

  while (latencyWindow.length > MAX_LATENCY_WINDOW) {
    latencyWindow.shift();
  }

  // Record sparkline telemetry sample every SAMPLE_INTERVAL_SEC
  let sampleAccumulatorSec = evaluated.sampleAccumulatorSec + safeDt;
  const history: TelemetryPoint[] = [...evaluated.history];
  if (sampleAccumulatorSec >= SAMPLE_INTERVAL_SEC) {
    sampleAccumulatorSec = 0;
    const p95 =
      latencyWindow.length > 0 ? Math.round(percentile(latencyWindow, 95)) : evaluated.globalMetrics.p95LatencyMs;
    const sampleErr =
      completedInWindow + errorsInWindow > 0
        ? (errorsInWindow / (completedInWindow + errorsInWindow)) * 100
        : evaluated.globalMetrics.errorRate;
    history.push({
      timestampSec: Math.round(elapsedSec * 10) / 10,
      rps: evaluated.globalMetrics.totalRps,
      p95LatencyMs: p95,
      errorPercent: Math.round(Math.max(sampleErr, evaluated.globalMetrics.errorRate) * 10) / 10,
      activePackets: nextPackets.length,
    });
    while (history.length > MAX_HISTORY_POINTS) {
      history.shift();
    }
    completedInWindow = Math.floor(completedInWindow * 0.45);
    errorsInWindow = Math.floor(errorsInWindow * 0.45);
  }

  return evaluateFlowMetrics(
    {
      ...evaluated,
      packets: nextPackets,
      history,
      nextPacketId,
      spawnAccumulator,
      rrCounters,
      latencyWindow,
      completedInWindow,
      errorsInWindow,
      sampleAccumulatorSec,
    },
    0,
  );
}

export function addNode(
  state: SimulationState,
  kind: NodeKind,
  x: number,
  y: number,
): { state: SimulationState; nodeId: string } {
  const def = NODE_DEFAULTS[kind];
  const nodeId = `${kind}-${Date.now().toString(36)}-${state.nodes.length + 1}`;
  const newNode: SimNode = {
    id: nodeId,
    kind,
    label: `${def.label} ${state.nodes.filter((n) => n.kind === kind).length + 1}`,
    x,
    y,
    capacityRps: def.capacityRps,
    baseLatencyMs: def.baseLatencyMs,
    replicas: def.replicas,
    cacheHitRate: def.cacheHitRate,
    errorRate: 0.002,
    fault: "none",
  };
  const next = evaluateFlowMetrics({ ...state, nodes: [...state.nodes, newNode] }, 0);
  return { state: next, nodeId };
}

export function removeNode(state: SimulationState, nodeId: string): SimulationState {
  const nodes = state.nodes.filter((n) => n.id !== nodeId);
  const edges = state.edges.filter((e) => e.source !== nodeId && e.target !== nodeId);
  const packets = state.packets.filter((p) => p.sourceId !== nodeId && p.targetId !== nodeId);
  return evaluateFlowMetrics({ ...state, nodes, edges, packets }, 0);
}

export function updateNode(
  state: SimulationState,
  nodeId: string,
  patch: Partial<Omit<SimNode, "id">>,
): SimulationState {
  const nodes = state.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n));
  return evaluateFlowMetrics({ ...state, nodes }, 0);
}

export function moveNode(
  state: SimulationState,
  nodeId: string,
  x: number,
  y: number,
): SimulationState {
  const nodes = state.nodes.map((n) => (n.id === nodeId ? { ...n, x, y } : n));
  return { ...state, nodes };
}

export function addEdge(
  state: SimulationState,
  source: string,
  target: string,
  latencyMs = 6,
): SimulationState {
  if (source === target) return state;
  const exists = state.edges.some((e) => e.source === source && e.target === target);
  if (exists) return state;
  const hasNodes =
    state.nodes.some((n) => n.id === source) && state.nodes.some((n) => n.id === target);
  if (!hasNodes) return state;
  const edge: SimEdge = {
    id: `e-${source}-${target}-${state.edges.length + 1}`,
    source,
    target,
    latencyMs,
  };
  return evaluateFlowMetrics({ ...state, edges: [...state.edges, edge] }, 0);
}

export function removeEdge(state: SimulationState, edgeId: string): SimulationState {
  const edges = state.edges.filter((e) => e.id !== edgeId);
  const packets = state.packets.filter((p) => p.edgeId !== edgeId);
  return evaluateFlowMetrics({ ...state, edges, packets }, 0);
}

export function setNodeFault(
  state: SimulationState,
  nodeId: string,
  fault: FaultType,
): SimulationState {
  return updateNode(state, nodeId, { fault });
}

export function applyChaosScenario(
  state: SimulationState,
  scenario: ChaosScenario,
): SimulationState {
  if (scenario === "clear") {
    const nodes = state.nodes.map((n) => ({ ...n, fault: "none" as FaultType }));
    return evaluateFlowMetrics({ ...state, nodes, trafficPattern: "steady" }, 0);
  }
  if (scenario === "kill_db") {
    const targetDb =
      state.nodes.find((n) => n.kind === "database" && /primary/i.test(n.label)) ??
      state.nodes.find((n) => n.kind === "database");
    if (!targetDb) return state;
    return setNodeFault(state, targetDb.id, "outage");
  }
  if (scenario === "flush_cache") {
    const nodes = state.nodes.map((n) =>
      n.kind === "cache" || n.kind === "cdn" ? { ...n, fault: "cache_flush" as FaultType } : n,
    );
    return evaluateFlowMetrics({ ...state, nodes }, 0);
  }
  // scenario === "spike"
  return evaluateFlowMetrics(
    {
      ...state,
      trafficPattern: "spike",
      targetRps: Math.min(2000, Math.round(state.targetRps * 1.4)),
    },
    0,
  );
}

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
  CircuitState,
  FaultType,
  GlobalMetrics,
  IncidentEvent,
  LatencySample,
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
const MAX_LATENCY_SAMPLES = 260;
const LATENCY_WINDOW_SEC = 6.0;
const MAX_HISTORY_POINTS = 60;
const MAX_EVENTS = 30;
const SAMPLE_INTERVAL_SEC = 0.25;

function cloneNodes(nodes: readonly SimNode[]): SimNode[] {
  return nodes.map((n) => ({ ...n }));
}

function cloneEdges(edges: readonly SimEdge[]): SimEdge[] {
  return edges.map((e) => ({ ...e }));
}

function appendEvent(
  events: readonly IncidentEvent[],
  nextEventId: number,
  timestampSec: number,
  severity: IncidentEvent["severity"],
  message: string,
): { events: IncidentEvent[]; nextEventId: number } {
  const entry: IncidentEvent = {
    id: nextEventId,
    timestampSec: Math.round(timestampSec * 10) / 10,
    severity,
    message,
  };
  return {
    events: [entry, ...events].slice(0, MAX_EVENTS),
    nextEventId: nextEventId + 1,
  };
}

function buildEmptyNodeMetrics(nodes: readonly SimNode[]): Record<string, NodeRuntimeMetrics> {
  const map: Record<string, NodeRuntimeMetrics> = {};
  for (const node of nodes) {
    map[node.id] = {
      currentRps: 0,
      utilization: 0,
      p95LatencyMs: node.fault === "outage" ? 350 : node.baseLatencyMs,
      errorPercent: node.fault === "outage" ? 100 : 0,
      queueDepth: 0,
      health: node.fault === "outage" ? "down" : "healthy",
      circuitState: "closed",
      circuitTimerSec: 0,
      retryAmplificationRps: 0,
      scaleCooldownSec: 0,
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
  const initialEvents = appendEvent(
    [],
    1,
    0,
    "info",
    `Loaded "${preset.name}" (${nodes.length} nodes, ${edges.length} links)`,
  );
  const state: SimulationState = {
    nodes,
    edges,
    packets: [],
    nodeMetrics: buildEmptyNodeMetrics(nodes),
    globalMetrics: emptyGlobalMetrics(),
    history: [],
    events: initialEvents.events,
    nextEventId: initialEvents.nextEventId,
    elapsedSec: 0,
    targetRps: preset.defaultRps,
    trafficPattern: "steady",
    surgeRemainingSec: 0,
    nextPacketId: 1,
    spawnAccumulator: 0,
    rrCounters: {},
    latencySamples: [],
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
  prevMetrics: Record<string, NodeRuntimeMetrics>,
): { loads: Map<string, number>; retryAmp: Map<string, number> } {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const outgoing = buildOutgoingMap(edges);
  const loads = new Map<string, number>();
  const retryAmp = new Map<string, number>();
  for (const node of nodes) {
    loads.set(node.id, 0);
    retryAmp.set(node.id, 0);
  }

  const clients = nodes.filter((n) => n.kind === "client");
  if (clients.length === 0) return { loads, retryAmp };

  const perClient = effectiveRps / clients.length;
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
    const pm = prevMetrics[node.id];
    if (node.fault === "outage" || pm?.circuitState === "open") continue;

    const hitRate = effectiveCacheHitRate(node);
    const baseForwarded = item.rps * (1 - hitRate);
    if (baseForwarded < 0.5) continue;

    const outs = outgoing.get(node.id) ?? [];
    if (outs.length === 0) continue;

    // Retry amplification: when maxRetries > 0 and downstream is failing, traffic amplifies.
    let extraRetry = 0;
    if (node.maxRetries > 0) {
      const worstDownErr = outs.reduce((acc, e) => {
        const tm = prevMetrics[e.target];
        return Math.max(acc, tm?.errorPercent ?? 0);
      }, 0);
      if (worstDownErr >= 5) {
        extraRetry = baseForwarded * (worstDownErr / 100) * node.maxRetries * 0.65;
        retryAmp.set(node.id, (retryAmp.get(node.id) ?? 0) + extraRetry);
      }
    }

    const totalForward = baseForwarded + extraRetry;
    const splitRps = totalForward / outs.length;
    for (const edge of outs) {
      if (nodeById.has(edge.target)) {
        queue.push({ id: edge.target, rps: splitRps, depth: item.depth + 1 });
      }
    }
  }

  return { loads, retryAmp };
}

function updateCircuitBreaker(
  node: SimNode,
  prev: NodeRuntimeMetrics | undefined,
  downstreamUnhealthy: boolean,
  localErrorPct: number,
  dtSec: number,
): { state: CircuitState; timer: number; event?: { severity: IncidentEvent["severity"]; msg: string } } {
  if (!node.circuitBreakerEnabled) {
    return { state: "closed", timer: 0 };
  }
  const currentState: CircuitState = prev?.circuitState ?? "closed";
  let timer = Math.max(0, (prev?.circuitTimerSec ?? 0) - dtSec);
  const bad = downstreamUnhealthy || localErrorPct >= 35;

  if (currentState === "closed") {
    if (bad && dtSec > 0) {
      return {
        state: "open",
        timer: 5.0,
        event: {
          severity: "warn",
          msg: `Circuit Breaker OPEN on ${node.label} — fast-failing cascade`,
        },
      };
    }
    return { state: "closed", timer: 0 };
  }

  if (currentState === "open") {
    if (timer <= 0 && dtSec > 0) {
      return {
        state: "half_open",
        timer: 2.0,
        event: {
          severity: "info",
          msg: `Circuit Breaker HALF-OPEN probing ${node.label}`,
        },
      };
    }
    return { state: "open", timer };
  }

  // half_open
  if (bad && dtSec > 0) {
    return {
      state: "open",
      timer: 5.0,
      event: {
        severity: "warn",
        msg: `Circuit Breaker re-opened on ${node.label}`,
      },
    };
  }
  if (timer <= 0 && dtSec > 0) {
    return {
      state: "closed",
      timer: 0,
      event: {
        severity: "info",
        msg: `Circuit Breaker CLOSED on ${node.label} — recovered`,
      },
    };
  }
  return { state: "half_open", timer };
}

function evaluateFlowMetrics(state: SimulationState, dtSec: number): SimulationState {
  const effectiveRps = computeEffectiveRps(
    state.targetRps,
    state.trafficPattern,
    state.elapsedSec,
    state.surgeRemainingSec,
  );
  const outgoing = buildOutgoingMap(state.edges);
  const { loads, retryAmp } = computeNodeLoads(
    state.nodes,
    state.edges,
    effectiveRps,
    state.nodeMetrics,
  );

  let events = state.events;
  let nextEventId = state.nextEventId;
  const nextNodes = [...state.nodes];
  const nextMetrics: Record<string, NodeRuntimeMetrics> = {};
  let bottleneckNodeId: string | null = null;
  let bottleneckScore = 0;
  let bottleneckReason: string | null = null;

  for (let i = 0; i < nextNodes.length; i++) {
    const node = nextNodes[i];
    const prev = state.nodeMetrics[node.id];
    const currentRps = Math.round(loads.get(node.id) ?? 0);
    const ampRps = Math.round(retryAmp.get(node.id) ?? 0);
    const effectiveCap = computeNodeEffectiveCapacity(node);
    const utilization =
      node.fault === "outage"
        ? 0
        : effectiveCap > 0
          ? currentRps / effectiveCap
          : 2;

    const rawErrorPct = computeNodeErrorPercent(node, utilization);
    const outs = outgoing.get(node.id) ?? [];
    const downstreamUnhealthy = outs.some((e) => {
      const target = state.nodes.find((n) => n.id === e.target);
      const tm = state.nodeMetrics[e.target];
      return target?.fault === "outage" || (tm?.errorPercent ?? 0) >= 35;
    });

    const cb = updateCircuitBreaker(node, prev, downstreamUnhealthy, rawErrorPct, dtSec);
    if (cb.event) {
      const updated = appendEvent(events, nextEventId, state.elapsedSec, cb.event.severity, cb.event.msg);
      events = updated.events;
      nextEventId = updated.nextEventId;
    }

    const cbOpen = cb.state === "open";
    const errorPercent = cbOpen ? Math.max(rawErrorPct, 5) : rawErrorPct;
    const p95LatencyMs = computeNodeLatency(node, utilization, cbOpen);
    const health = cbOpen ? "degraded" : classifyNodeHealth(node, utilization, errorPercent);
    const queueDepth =
      node.kind === "queue" || utilization > 0.85
        ? Math.max(0, Math.round((utilization - 0.7) * currentRps * 0.15))
        : 0;

    // HPA Auto-Scaling
    let scaleCooldownSec = Math.max(0, (prev?.scaleCooldownSec ?? 0) - dtSec);
    if (node.autoScale && node.fault !== "outage" && dtSec > 0 && scaleCooldownSec <= 0) {
      if (utilization > 0.78 && node.replicas < node.maxReplicas) {
        const nextReplicas = node.replicas + 1;
        nextNodes[i] = { ...node, replicas: nextReplicas };
        scaleCooldownSec = 3.5;
        const updated = appendEvent(
          events,
          nextEventId,
          state.elapsedSec,
          "info",
          `HPA scaled ${node.label} up to x${nextReplicas} replicas`,
        );
        events = updated.events;
        nextEventId = updated.nextEventId;
      } else if (utilization < 0.35 && node.replicas > node.minReplicas) {
        const nextReplicas = node.replicas - 1;
        nextNodes[i] = { ...node, replicas: nextReplicas };
        scaleCooldownSec = 5.0;
        const updated = appendEvent(
          events,
          nextEventId,
          state.elapsedSec,
          "info",
          `HPA scaled ${node.label} down to x${nextReplicas} replicas`,
        );
        events = updated.events;
        nextEventId = updated.nextEventId;
      }
    }

    const processedDelta = currentRps * dtSec;
    const errorsDelta = processedDelta * (errorPercent / 100);

    nextMetrics[node.id] = {
      currentRps,
      utilization: Math.round(utilization * 1000) / 1000,
      p95LatencyMs,
      errorPercent,
      queueDepth,
      health,
      circuitState: cb.state,
      circuitTimerSec: Math.round(cb.timer * 100) / 100,
      retryAmplificationRps: ampRps,
      scaleCooldownSec: Math.round(scaleCooldownSec * 100) / 100,
      totalProcessed: (prev?.totalProcessed ?? 0) + processedDelta,
      totalErrors: (prev?.totalErrors ?? 0) + errorsDelta,
    };

    if (node.kind !== "client") {
      const score =
        node.fault === "outage"
          ? 100
          : cbOpen
            ? 25
            : utilization * 10 + (node.fault === "latency_spike" ? 6 : 0) + errorPercent * 0.2;
      if (score > bottleneckScore && (health !== "healthy" || utilization >= 0.7)) {
        bottleneckScore = score;
        bottleneckNodeId = node.id;
        if (node.fault === "outage") {
          bottleneckReason = `${node.label} is DOWN (outage injected)`;
        } else if (cbOpen) {
          bottleneckReason = `${node.label} circuit breaker OPEN (fast-failing)`;
        } else if (utilization > 1.0) {
          bottleneckReason = `${node.label} overloaded (${Math.round(utilization * 100)}% capacity)`;
        } else if (node.fault === "latency_spike") {
          bottleneckReason = `${node.label} latency spike (${p95LatencyMs} ms)`;
        } else if (node.fault === "packet_loss") {
          bottleneckReason = `${node.label} dropping packets (${errorPercent.toFixed(1)}% errors)`;
        } else {
          bottleneckReason = `${node.label} nearing saturation (${Math.round(utilization * 100)}%)`;
        }
      }
    }
  }

  const values = state.latencySamples.map((s) => s.ms);
  const p50 = values.length > 0 ? Math.round(percentile(values, 50)) : 24;
  const p95 = values.length > 0 ? Math.round(percentile(values, 95)) : 48;
  const p99 = values.length > 0 ? Math.round(percentile(values, 99)) : 62;

  let maxCriticalErr = 0;
  for (const node of nextNodes) {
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
    nodes: nextNodes,
    nodeMetrics: nextMetrics,
    globalMetrics,
    events,
    nextEventId,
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
  const surgeRemainingSec = Math.max(0, state.surgeRemainingSec - safeDt);
  const evaluated = evaluateFlowMetrics({ ...state, elapsedSec, surgeRemainingSec }, safeDt);
  const nodeById = new Map(evaluated.nodes.map((n) => [n.id, n]));
  const outgoing = buildOutgoingMap(evaluated.edges);

  let nextPacketId = evaluated.nextPacketId;
  const rrCounters: Record<string, number> = { ...evaluated.rrCounters };
  const nextPackets: Packet[] = [];
  const latencySamples: LatencySample[] = evaluated.latencySamples.filter(
    (s) => s.timeSec >= elapsedSec - LATENCY_WINDOW_SEC,
  );
  let completedInWindow = evaluated.completedInWindow;
  let errorsInWindow = evaluated.errorsInWindow;

  for (const pkt of evaluated.packets) {
    const edge = evaluated.edges.find((e) => e.id === pkt.edgeId);
    if (!edge) continue;
    const speed = pkt.status === "slow" ? 0.9 : pkt.status === "error" ? 1.55 : 1.4;
    const nextProgress = pkt.progress + safeDt * speed;

    if (nextProgress < 1) {
      nextPackets.push({ ...pkt, progress: nextProgress });
      continue;
    }

    const target = nodeById.get(pkt.targetId);
    if (!target) {
      completedInWindow += 1;
      latencySamples.push({ timeSec: elapsedSec, ms: pkt.accumulatedLatencyMs });
      continue;
    }

    const tm = evaluated.nodeMetrics[target.id];
    const totalLatency = pkt.accumulatedLatencyMs + edge.latencyMs + tm.p95LatencyMs;

    if (tm.circuitState === "open") {
      errorsInWindow += 1;
      latencySamples.push({ timeSec: elapsedSec, ms: Math.min(25, pkt.accumulatedLatencyMs + 2) });
      continue;
    }

    if (target.fault === "outage") {
      errorsInWindow += 1;
      latencySamples.push({ timeSec: elapsedSec, ms: totalLatency });
      continue;
    }

    const dropRoll = rng() * 100;
    if (dropRoll < tm.errorPercent) {
      errorsInWindow += 1;
      latencySamples.push({ timeSec: elapsedSec, ms: totalLatency });
      continue;
    }

    const hitRate = effectiveCacheHitRate(target);
    if (hitRate > 0 && rng() < hitRate) {
      completedInWindow += 1;
      latencySamples.push({ timeSec: elapsedSec, ms: totalLatency * 0.65 });
      continue;
    }

    const outs = outgoing.get(target.id) ?? [];
    if (outs.length === 0 || pkt.hopCount >= 9) {
      completedInWindow += 1;
      latencySamples.push({ timeSec: elapsedSec, ms: totalLatency });
      continue;
    }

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
      latencySamples.push({ timeSec: elapsedSec, ms: totalLatency });
    }
  }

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

  while (latencySamples.length > MAX_LATENCY_SAMPLES) {
    latencySamples.shift();
  }

  let sampleAccumulatorSec = evaluated.sampleAccumulatorSec + safeDt;
  const history: TelemetryPoint[] = [...evaluated.history];
  if (sampleAccumulatorSec >= SAMPLE_INTERVAL_SEC) {
    sampleAccumulatorSec = 0;
    const vals = latencySamples.map((s) => s.ms);
    const p95 =
      vals.length > 0 ? Math.round(percentile(vals, 95)) : evaluated.globalMetrics.p95LatencyMs;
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
      latencySamples,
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
    circuitBreakerEnabled: false,
    maxRetries: 0,
    autoScale: false,
    minReplicas: def.replicas,
    maxReplicas: Math.max(6, def.replicas + 3),
  };
  const ev = appendEvent(
    state.events,
    state.nextEventId,
    state.elapsedSec,
    "info",
    `Added ${newNode.label}`,
  );
  const next = evaluateFlowMetrics(
    { ...state, nodes: [...state.nodes, newNode], events: ev.events, nextEventId: ev.nextEventId },
    0,
  );
  return { state: next, nodeId };
}

export function removeNode(state: SimulationState, nodeId: string): SimulationState {
  const target = state.nodes.find((n) => n.id === nodeId);
  const nodes = state.nodes.filter((n) => n.id !== nodeId);
  const edges = state.edges.filter((e) => e.source !== nodeId && e.target !== nodeId);
  const packets = state.packets.filter((p) => p.sourceId !== nodeId && p.targetId !== nodeId);
  const ev = target
    ? appendEvent(state.events, state.nextEventId, state.elapsedSec, "info", `Removed ${target.label}`)
    : { events: state.events, nextEventId: state.nextEventId };
  return evaluateFlowMetrics(
    { ...state, nodes, edges, packets, events: ev.events, nextEventId: ev.nextEventId },
    0,
  );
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
    const nodeMetrics: Record<string, NodeRuntimeMetrics> = {};
    for (const n of nodes) {
      const prev = state.nodeMetrics[n.id];
      nodeMetrics[n.id] = {
        currentRps: prev?.currentRps ?? 0,
        utilization: prev?.utilization ?? 0,
        p95LatencyMs: n.baseLatencyMs,
        errorPercent: 0,
        queueDepth: 0,
        health: "healthy",
        circuitState: "closed",
        circuitTimerSec: 0,
        retryAmplificationRps: 0,
        scaleCooldownSec: 0,
        totalProcessed: prev?.totalProcessed ?? 0,
        totalErrors: prev?.totalErrors ?? 0,
      };
    }
    const ev = appendEvent(
      state.events,
      state.nextEventId,
      state.elapsedSec,
      "info",
      "All chaos faults cleared — system recovering",
    );
    return evaluateFlowMetrics(
      {
        ...state,
        nodes,
        nodeMetrics,
        trafficPattern: "steady",
        surgeRemainingSec: 0,
        latencySamples: [],
        completedInWindow: 0,
        errorsInWindow: 0,
        events: ev.events,
        nextEventId: ev.nextEventId,
      },
      0,
    );
  }
  if (scenario === "kill_db") {
    const targetDb =
      state.nodes.find((n) => n.kind === "database" && /primary/i.test(n.label)) ??
      state.nodes.find((n) => n.kind === "database");
    if (!targetDb) return state;
    const ev = appendEvent(
      state.events,
      state.nextEventId,
      state.elapsedSec,
      "critical",
      `Chaos: OUTAGE injected on ${targetDb.label}`,
    );
    return evaluateFlowMetrics(
      {
        ...state,
        nodes: state.nodes.map((n) => (n.id === targetDb.id ? { ...n, fault: "outage" } : n)),
        events: ev.events,
        nextEventId: ev.nextEventId,
      },
      0,
    );
  }
  if (scenario === "flush_cache") {
    const nodes = state.nodes.map((n) =>
      n.kind === "cache" || n.kind === "cdn" ? { ...n, fault: "cache_flush" as FaultType } : n,
    );
    const ev = appendEvent(
      state.events,
      state.nextEventId,
      state.elapsedSec,
      "warn",
      "Chaos: Cache layer flushed (0% hit rate)",
    );
    return evaluateFlowMetrics({ ...state, nodes, events: ev.events, nextEventId: ev.nextEventId }, 0);
  }
  // scenario === "spike": immediate 3x surge for 8s without mutating targetRps slider!
  const ev = appendEvent(
    state.events,
    state.nextEventId,
    state.elapsedSec,
    "warn",
    "Chaos: Instant 3x traffic surge active (8s)",
  );
  return evaluateFlowMetrics(
    {
      ...state,
      surgeRemainingSec: 8.0,
      events: ev.events,
      nextEventId: ev.nextEventId,
    },
    0,
  );
}

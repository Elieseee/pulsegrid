import { AlertTriangle, Maximize2, Minus, Plus, Zap } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from "react";
import { NODE_DEFAULTS } from "../engine/presets";
import type { HealthState, Packet, SimEdge, SimNode, SimulationState } from "../engine/types";

interface CanvasStageProps {
  simRef: React.MutableRefObject<SimulationState>;
  presetVersion: number;
  selectedNodeId: string | null;
  selectedEdgeId: string | null;
  mode: "select" | "connect";
  connectSourceId: string | null;
  bottleneckNodeId: string | null;
  bottleneckReason: string | null;
  slaStatus: string;
  surgeRemainingSec: number;
  onSelectNode: (id: string | null) => void;
  onSelectEdge: (id: string | null) => void;
  onMoveNode: (id: string, x: number, y: number) => void;
  onMoveNodeEnd: () => void;
  onConnectNodes: (sourceId: string, targetId: string) => void;
}

const NODE_W = 126;
const NODE_H = 68;

const HEALTH_COLORS: Record<HealthState, string> = {
  healthy: "#34d399",
  degraded: "#f59e0b",
  overloaded: "#f43f5e",
  down: "#ef4444",
};

const PACKET_COLORS: Record<Packet["status"], string> = {
  ok: "#22d3ee",
  cached: "#34d399",
  slow: "#f59e0b",
  error: "#f43f5e",
};

function bezierPoint(
  x0: number,
  y0: number,
  cx1: number,
  cy1: number,
  cx2: number,
  cy2: number,
  x3: number,
  y3: number,
  t: number,
): { x: number; y: number } {
  const mt = 1 - t;
  const x = mt * mt * mt * x0 + 3 * mt * mt * t * cx1 + 3 * mt * t * t * cx2 + t * t * t * x3;
  const y = mt * mt * mt * y0 + 3 * mt * mt * t * cy1 + 3 * mt * t * t * cy2 + t * t * t * y3;
  return { x, y };
}

/** Smart port routing: horizontal ports for forward links, vertical ports when stacked. */
function edgeCurve(src: SimNode, dst: SimNode) {
  const dx = dst.x - src.x;
  const dy = dst.y - src.y;
  if (Math.abs(dx) < NODE_W * 0.6 && Math.abs(dy) >= NODE_H) {
    const goingDown = dy >= 0;
    const x0 = src.x;
    const y0 = goingDown ? src.y + NODE_H / 2 : src.y - NODE_H / 2;
    const x3 = dst.x;
    const y3 = goingDown ? dst.y - NODE_H / 2 : dst.y + NODE_H / 2;
    const span = Math.max(36, Math.abs(y3 - y0) * 0.45);
    return {
      x0,
      y0,
      cx1: x0,
      cy1: goingDown ? y0 + span : y0 - span,
      cx2: x3,
      cy2: goingDown ? y3 - span : y3 + span,
      x3,
      y3,
    };
  }
  const x0 = src.x + NODE_W / 2;
  const y0 = src.y;
  const x3 = dst.x - NODE_W / 2;
  const y3 = dst.y;
  const handle = Math.max(44, Math.abs(x3 - x0) * 0.5);
  return { x0, y0, cx1: x0 + handle, cy1: y0, cx2: x3 - handle, cy2: y3, x3, y3 };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scale: number,
  offsetX: number,
  offsetY: number,
) {
  const gridStep = 28 * scale;
  if (gridStep < 10) return;
  const startX = ((offsetX % gridStep) + gridStep) % gridStep;
  const startY = ((offsetY % gridStep) + gridStep) % gridStep;
  ctx.fillStyle = "rgba(148, 163, 184, 0.14)";
  for (let gx = startX; gx < w; gx += gridStep) {
    for (let gy = startY; gy < h; gy += gridStep) {
      ctx.fillRect(gx - 0.75, gy - 0.75, 1.5, 1.5);
    }
  }
}

function drawEdge(
  ctx: CanvasRenderingContext2D,
  edge: SimEdge,
  nodeById: Map<string, SimNode>,
  sim: SimulationState,
  isSelected: boolean,
) {
  const src = nodeById.get(edge.source);
  const dst = nodeById.get(edge.target);
  if (!src || !dst) return;
  const c = edgeCurve(src, dst);
  const dstHealth = sim.nodeMetrics[dst.id]?.health ?? "healthy";
  const srcCbOpen = sim.nodeMetrics[src.id]?.circuitState === "open";

  ctx.beginPath();
  ctx.moveTo(c.x0, c.y0);
  ctx.bezierCurveTo(c.cx1, c.cy1, c.cx2, c.cy2, c.x3, c.y3);
  ctx.lineWidth = isSelected ? 3 : 1.75;
  if (srcCbOpen) {
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = "rgba(167, 139, 250, 0.6)";
  } else {
    ctx.setLineDash([]);
    ctx.strokeStyle = isSelected
      ? "#22d3ee"
      : dstHealth === "down"
        ? "rgba(244, 63, 94, 0.58)"
        : dstHealth === "overloaded"
          ? "rgba(244, 63, 94, 0.42)"
          : "rgba(100, 116, 139, 0.45)";
  }
  ctx.stroke();
  ctx.setLineDash([]);

  const angle = Math.atan2(c.y3 - c.cy2, c.x3 - c.cx2);
  ctx.beginPath();
  ctx.moveTo(c.x3, c.y3);
  ctx.lineTo(c.x3 - 7 * Math.cos(angle - 0.42), c.y3 - 7 * Math.sin(angle - 0.42));
  ctx.lineTo(c.x3 - 7 * Math.cos(angle + 0.42), c.y3 - 7 * Math.sin(angle + 0.42));
  ctx.closePath();
  ctx.fillStyle = isSelected ? "#22d3ee" : srcCbOpen ? "#a78bfa" : "rgba(148, 163, 184, 0.65)";
  ctx.fill();
}

function drawPacket(ctx: CanvasRenderingContext2D, pkt: Packet, nodeById: Map<string, SimNode>) {
  const src = nodeById.get(pkt.sourceId);
  const dst = nodeById.get(pkt.targetId);
  if (!src || !dst) return;
  const c = edgeCurve(src, dst);
  const pt = bezierPoint(c.x0, c.y0, c.cx1, c.cy1, c.cx2, c.cy2, c.x3, c.y3, pkt.progress);
  const color = PACKET_COLORS[pkt.status];

  ctx.beginPath();
  ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
  ctx.fillStyle = `${color}33`;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(pt.x, pt.y, 2.8, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawTopChip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  text: string,
  bg: string,
  fg: string,
) {
  drawRoundedRect(ctx, x, y, w, 14, 4);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.font = "700 8px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + w / 2, y + 7.5);
}

function drawNodeCard(
  ctx: CanvasRenderingContext2D,
  node: SimNode,
  sim: SimulationState,
  isSelected: boolean,
) {
  const metric = sim.nodeMetrics[node.id];
  const spec = NODE_DEFAULTS[node.kind];
  const health = metric?.health ?? "healthy";
  const healthColor = HEALTH_COLORS[health];
  const x = node.x - NODE_W / 2;
  const y = node.y - NODE_H / 2;

  ctx.save();
  if (isSelected || health === "overloaded" || health === "down") {
    ctx.shadowColor = isSelected ? "#22d3ee" : healthColor;
    ctx.shadowBlur = isSelected ? 18 : 14;
  }
  drawRoundedRect(ctx, x, y, NODE_W, NODE_H, 10);
  ctx.fillStyle = "#0e1729";
  ctx.fill();
  ctx.lineWidth = isSelected ? 2 : 1.35;
  ctx.strokeStyle = isSelected ? "#22d3ee" : `${healthColor}aa`;
  ctx.stroke();
  ctx.restore();

  drawTopChip(ctx, x + 8, y + 7, 30, spec.shortCode, `${spec.color}26`, spec.color);

  if (node.autoScale) {
    drawTopChip(ctx, x + 42, y + 7, 26, "HPA", "rgba(34, 211, 238, 0.14)", "#22d3ee");
  }

  if (node.replicas > 1) {
    drawTopChip(ctx, x + NODE_W - 29, y + 7, 21, `x${node.replicas}`, "rgba(148,163,184,0.14)", "#cbd5e1");
  } else {
    ctx.beginPath();
    ctx.arc(x + NODE_W - 13, y + 14, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = healthColor;
    ctx.fill();
  }

  ctx.font = "600 11px Inter, system-ui, sans-serif";
  ctx.fillStyle = "#f1f5f9";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(node.label.slice(0, 16), x + 8, y + 34);

  const barW = NODE_W - 16;
  const utilPct = Math.max(0, Math.min(1, metric?.utilization ?? 0));
  drawRoundedRect(ctx, x + 8, y + 45, barW, 4, 2);
  ctx.fillStyle = "#1e293b";
  ctx.fill();
  if (utilPct > 0.01) {
    drawRoundedRect(ctx, x + 8, y + 45, Math.max(4, barW * utilPct), 4, 2);
    ctx.fillStyle = healthColor;
    ctx.fill();
  }

  ctx.font = "500 9.5px ui-monospace, SFMono-Regular, Menlo, monospace";
  ctx.fillStyle = "#94a3b8";
  ctx.textAlign = "left";
  ctx.fillText(`${metric?.currentRps ?? 0} rps`, x + 8, y + 58);
  ctx.textAlign = "right";
  ctx.fillStyle = health === "down" ? "#fda4af" : "#94a3b8";
  ctx.fillText(
    health === "down" ? "DOWN" : `${metric?.p95LatencyMs ?? node.baseLatencyMs}ms`,
    x + NODE_W - 8,
    y + 58,
  );

  // Above-card status chips (fault or circuit breaker state)
  if (node.fault !== "none") {
    const faultText = node.fault.replace("_", " ").toUpperCase();
    drawTopChip(ctx, x + 10, y - 16, NODE_W - 20, faultText, "#be123c", "#fff1f2");
  } else if (metric?.circuitState === "open") {
    drawTopChip(ctx, x + 16, y - 16, NODE_W - 32, "CB OPEN", "#6d28d9", "#ede9fe");
  } else if (metric?.circuitState === "half_open") {
    drawTopChip(ctx, x + 16, y - 16, NODE_W - 32, "CB HALF", "#b45309", "#fef3c7");
  }
}

export function CanvasStage({
  simRef,
  presetVersion,
  selectedNodeId,
  selectedEdgeId,
  mode,
  connectSourceId,
  bottleneckNodeId,
  bottleneckReason,
  slaStatus,
  surgeRemainingSec,
  onSelectNode,
  onSelectEdge,
  onMoveNode,
  onMoveNodeEnd,
  onConnectNodes,
}: CanvasStageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewRef = useRef({ scale: 1, offsetX: 0, offsetY: 0, w: 960, h: 540 });
  const dragRef = useRef<{ nodeId: string; dx: number; dy: number; moved: boolean } | null>(null);
  const panRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const cursorWorldRef = useRef<{ x: number; y: number } | null>(null);
  const [zoomPct, setZoomPct] = useState(100);
  const [isPanning, setIsPanning] = useState(false);

  const statePropsRef = useRef({ selectedNodeId, selectedEdgeId, mode, connectSourceId });
  statePropsRef.current = { selectedNodeId, selectedEdgeId, mode, connectSourceId };

  const fitToView = useCallback(() => {
    const view = viewRef.current;
    const nodes = simRef.current.nodes;
    if (nodes.length === 0) {
      view.scale = 1;
      view.offsetX = 0;
      view.offsetY = 0;
      setZoomPct(100);
      return;
    }
    const minX = Math.min(...nodes.map((n) => n.x - NODE_W / 2)) - 42;
    const maxX = Math.max(...nodes.map((n) => n.x + NODE_W / 2)) + 42;
    const minY = Math.min(...nodes.map((n) => n.y - NODE_H / 2)) - 52;
    const maxY = Math.max(...nodes.map((n) => n.y + NODE_H / 2)) + 52;
    const bw = Math.max(200, maxX - minX);
    const bh = Math.max(200, maxY - minY);
    const scale = Math.min(1.16, Math.max(0.4, Math.min(view.w / bw, view.h / bh)));
    view.scale = scale;
    view.offsetX = (view.w - bw * scale) / 2 - minX * scale;
    view.offsetY = (view.h - bh * scale) / 2 - minY * scale;
    setZoomPct(Math.round(scale * 100));
  }, [simRef]);

  const adjustZoom = useCallback((factor: number, centerX?: number, centerY?: number) => {
    const v = viewRef.current;
    const cx = centerX ?? v.w / 2;
    const cy = centerY ?? v.h / 2;
    const nextScale = Math.min(2.2, Math.max(0.4, v.scale * factor));
    const ratio = nextScale / v.scale;
    v.offsetX = cx - (cx - v.offsetX) * ratio;
    v.offsetY = cy - (cy - v.offsetY) * ratio;
    v.scale = nextScale;
    setZoomPct(Math.round(nextScale * 100));
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      viewRef.current.w = Math.max(100, rect.width);
      viewRef.current.h = Math.max(100, rect.height);
      canvas.width = Math.round(viewRef.current.w * dpr);
      canvas.height = Math.round(viewRef.current.h * dpr);
      fitToView();
    };

    const ro = new ResizeObserver(resize);
    ro.observe(container);
    resize();
    return () => ro.disconnect();
  }, [fitToView]);

  useEffect(() => {
    fitToView();
  }, [presetVersion, fitToView]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    const render = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const { w, h, scale, offsetX, offsetY } = viewRef.current;
      const sim = simRef.current;
      const { selectedNodeId: selNode, selectedEdgeId: selEdge, connectSourceId: srcId } =
        statePropsRef.current;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "#070b14";
      ctx.fillRect(0, 0, w, h);
      drawGrid(ctx, w, h, scale, offsetX, offsetY);

      ctx.save();
      ctx.translate(offsetX, offsetY);
      ctx.scale(scale, scale);

      const nodeById = new Map(sim.nodes.map((n) => [n.id, n]));
      for (const edge of sim.edges) {
        drawEdge(ctx, edge, nodeById, sim, edge.id === selEdge);
      }

      if (srcId && cursorWorldRef.current) {
        const src = nodeById.get(srcId);
        if (src) {
          ctx.save();
          ctx.setLineDash([6, 5]);
          ctx.beginPath();
          ctx.moveTo(src.x + NODE_W / 2, src.y);
          ctx.lineTo(cursorWorldRef.current.x, cursorWorldRef.current.y);
          ctx.strokeStyle = "#22d3ee";
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.restore();
        }
      }

      for (const pkt of sim.packets) {
        drawPacket(ctx, pkt, nodeById);
      }
      for (const node of sim.nodes) {
        drawNodeCard(ctx, node, sim, node.id === selNode || node.id === srcId);
      }

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [simRef]);

  function toWorld(clientX: number, clientY: number, rect: DOMRect) {
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const v = viewRef.current;
    return { x: (sx - v.offsetX) / v.scale, y: (sy - v.offsetY) / v.scale, sx, sy };
  }

  function hitTestNode(wx: number, wy: number): SimNode | null {
    const nodes = simRef.current.nodes;
    for (let i = nodes.length - 1; i >= 0; i--) {
      const n = nodes[i];
      if (
        wx >= n.x - NODE_W / 2 &&
        wx <= n.x + NODE_W / 2 &&
        wy >= n.y - NODE_H / 2 &&
        wy <= n.y + NODE_H / 2
      ) {
        return n;
      }
    }
    return null;
  }

  function hitTestEdge(wx: number, wy: number): SimEdge | null {
    const nodeById = new Map(simRef.current.nodes.map((n) => [n.id, n]));
    for (const edge of simRef.current.edges) {
      const src = nodeById.get(edge.source);
      const dst = nodeById.get(edge.target);
      if (!src || !dst) continue;
      const c = edgeCurve(src, dst);
      for (let i = 1; i <= 15; i++) {
        const pt = bezierPoint(c.x0, c.y0, c.cx1, c.cy1, c.cx2, c.cy2, c.x3, c.y3, i / 16);
        if (Math.hypot(wx - pt.x, wy - pt.y) <= 10) return edge;
      }
    }
    return null;
  }

  function handlePointerDown(e: ReactPointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const { x, y, sx, sy } = toWorld(e.clientX, e.clientY, rect);
    const hitNode = hitTestNode(x, y);

    if (mode === "connect") {
      if (hitNode) {
        if (!connectSourceId) onSelectNode(hitNode.id);
        else if (connectSourceId !== hitNode.id) onConnectNodes(connectSourceId, hitNode.id);
        else onSelectNode(null);
      } else {
        onSelectNode(null);
      }
      return;
    }

    if (hitNode) {
      onSelectNode(hitNode.id);
      dragRef.current = { nodeId: hitNode.id, dx: x - hitNode.x, dy: y - hitNode.y, moved: false };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    const hitEdge = hitTestEdge(x, y);
    if (hitEdge) {
      onSelectEdge(hitEdge.id);
      return;
    }

    onSelectNode(null);
    onSelectEdge(null);
    panRef.current = {
      startX: sx,
      startY: sy,
      origX: viewRef.current.offsetX,
      origY: viewRef.current.offsetY,
    };
    setIsPanning(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: ReactPointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const { x, y, sx, sy } = toWorld(e.clientX, e.clientY, rect);
    cursorWorldRef.current = { x, y };

    if (dragRef.current) {
      dragRef.current.moved = true;
      onMoveNode(dragRef.current.nodeId, Math.round(x - dragRef.current.dx), Math.round(y - dragRef.current.dy));
      return;
    }

    if (panRef.current) {
      viewRef.current.offsetX = panRef.current.origX + (sx - panRef.current.startX);
      viewRef.current.offsetY = panRef.current.origY + (sy - panRef.current.startY);
    }
  }

  function handlePointerUp(e: ReactPointerEvent<HTMLCanvasElement>) {
    if (dragRef.current) {
      const didMove = dragRef.current.moved;
      e.currentTarget.releasePointerCapture(e.pointerId);
      dragRef.current = null;
      if (didMove) onMoveNodeEnd();
    }
    if (panRef.current) {
      e.currentTarget.releasePointerCapture(e.pointerId);
      panRef.current = null;
      setIsPanning(false);
    }
  }

  function handleWheel(e: ReactWheelEvent<HTMLCanvasElement>) {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    adjustZoom(factor, sx, sy);
  }

  return (
    <main className="canvas-stage" ref={containerRef}>
      <canvas
        ref={canvasRef}
        className={mode === "connect" ? "connect-cursor" : isPanning ? "grabbing" : ""}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={handleWheel}
      />

      <div className="canvas-banner-stack">
        {mode === "connect" && (
          <div className="connect-banner">
            {connectSourceId
              ? "Click a target node to create the link (Esc to cancel)"
              : "Connect Mode: click the source node"}
          </div>
        )}
        {surgeRemainingSec > 0 && (
          <div className="incident-banner warn">
            <Zap size={13} />
            3x Traffic Surge active — {Math.ceil(surgeRemainingSec)}s remaining
          </div>
        )}
        {bottleneckReason && (
          <button
            className={`incident-banner ${slaStatus === "BREACHED" ? "" : "warn"}`}
            onClick={() => bottleneckNodeId && onSelectNode(bottleneckNodeId)}
            title="Click to inspect bottleneck node"
          >
            <AlertTriangle size={13} />
            {bottleneckReason}
          </button>
        )}
      </div>

      <div className="canvas-legend">
        <span className="legend-item">
          <span className="dot" style={{ background: "#22d3ee" }} /> OK
        </span>
        <span className="legend-item">
          <span className="dot" style={{ background: "#34d399" }} /> Cached
        </span>
        <span className="legend-item">
          <span className="dot" style={{ background: "#f59e0b" }} /> Slow
        </span>
        <span className="legend-item">
          <span className="dot" style={{ background: "#f43f5e" }} /> Error
        </span>
      </div>

      <div className="canvas-overlay-br">
        <button
          className="btn btn-sm btn-icon"
          onClick={() => adjustZoom(0.85)}
          aria-label="Zoom out"
          title="Zoom out"
        >
          <Minus size={13} />
        </button>
        <span className="zoom-readout">{zoomPct}%</span>
        <button
          className="btn btn-sm btn-icon"
          onClick={() => adjustZoom(1.18)}
          aria-label="Zoom in"
          title="Zoom in"
        >
          <Plus size={13} />
        </button>
        <button className="btn btn-sm" onClick={fitToView} title="Fit topology to viewport">
          <Maximize2 size={13} />
          Fit View
        </button>
      </div>
    </main>
  );
}

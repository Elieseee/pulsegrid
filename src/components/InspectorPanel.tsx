import { ShieldAlert, TrendingUp, Trash2 } from "lucide-react";
import type {
  FaultType,
  GlobalMetrics,
  IncidentEvent,
  NodeRuntimeMetrics,
  SimEdge,
  SimNode,
} from "../engine/types";

interface InspectorPanelProps {
  selectedNode: SimNode | null;
  selectedNodeMetrics: NodeRuntimeMetrics | null;
  selectedEdge: SimEdge | null;
  nodes: readonly SimNode[];
  edges: readonly SimEdge[];
  globalMetrics: GlobalMetrics;
  events: readonly IncidentEvent[];
  onUpdateNode: (id: string, patch: Partial<Omit<SimNode, "id">>) => void;
  onDeleteNode: (id: string) => void;
  onUpdateEdgeLatency: (edgeId: string, latencyMs: number) => void;
  onDeleteEdge: (edgeId: string) => void;
}

const FAULT_OPTIONS: ReadonlyArray<{ id: FaultType; label: string }> = [
  { id: "none", label: "None" },
  { id: "outage", label: "Outage" },
  { id: "latency_spike", label: "Latency +320ms" },
  { id: "packet_loss", label: "Packet Loss 35%" },
  { id: "cache_flush", label: "Cache Flush" },
];

const EVENT_COLORS: Record<IncidentEvent["severity"], string> = {
  info: "#38bdf8",
  warn: "#f59e0b",
  critical: "#f43f5e",
};

export function InspectorPanel({
  selectedNode,
  selectedNodeMetrics,
  selectedEdge,
  nodes,
  edges,
  globalMetrics,
  events,
  onUpdateNode,
  onDeleteNode,
  onUpdateEdgeLatency,
  onDeleteEdge,
}: InspectorPanelProps) {
  if (selectedNode && selectedNodeMetrics) {
    const utilPct = Math.round(selectedNodeMetrics.utilization * 100);
    return (
      <aside className="inspector">
        <div className="panel-section">
          <div className="inspector-header">
            <span className="inspector-title">{selectedNode.label}</span>
            <span className={`status-pill ${selectedNodeMetrics.health}`}>
              {selectedNodeMetrics.health}
            </span>
          </div>
          <div className="stat-grid">
            <div className="stat-card">
              <div className="stat-k">Throughput</div>
              <div className="stat-v">{selectedNodeMetrics.currentRps} rps</div>
            </div>
            <div className="stat-card">
              <div className="stat-k">Utilization</div>
              <div className="stat-v">{utilPct}%</div>
            </div>
            <div className="stat-card">
              <div className="stat-k">p95 Latency</div>
              <div className="stat-v">
                {selectedNodeMetrics.health === "down"
                  ? "DOWN"
                  : `${selectedNodeMetrics.p95LatencyMs} ms`}
              </div>
            </div>
            <div className="stat-card">
              <div className="stat-k">Error Rate</div>
              <div className="stat-v">{selectedNodeMetrics.errorPercent.toFixed(1)}%</div>
            </div>
          </div>
        </div>

        <div className="panel-section">
          <div className="section-title">Configuration</div>
          <label className="field">
            <span className="field-row">Label</span>
            <input
              className="text-input"
              value={selectedNode.label}
              onChange={(e) => onUpdateNode(selectedNode.id, { label: e.target.value })}
            />
          </label>

          <label className="field">
            <span className="field-row">
              <span>Capacity per replica</span>
              <code>{selectedNode.capacityRps} rps</code>
            </span>
            <input
              type="range"
              min={50}
              max={2000}
              step={10}
              value={selectedNode.capacityRps}
              onChange={(e) =>
                onUpdateNode(selectedNode.id, { capacityRps: Number(e.target.value) })
              }
            />
          </label>

          <label className="field">
            <span className="field-row">
              <span>Base latency</span>
              <code>{selectedNode.baseLatencyMs} ms</code>
            </span>
            <input
              type="range"
              min={1}
              max={250}
              step={1}
              value={selectedNode.baseLatencyMs}
              onChange={(e) =>
                onUpdateNode(selectedNode.id, { baseLatencyMs: Number(e.target.value) })
              }
            />
          </label>

          <label className="field">
            <span className="field-row">
              <span>Replicas</span>
              <code>x{selectedNode.replicas}</code>
            </span>
            <input
              type="range"
              min={1}
              max={12}
              step={1}
              value={selectedNode.replicas}
              onChange={(e) => {
                const replicas = Number(e.target.value);
                onUpdateNode(selectedNode.id, {
                  replicas,
                  maxReplicas: Math.max(selectedNode.maxReplicas, replicas),
                });
              }}
            />
          </label>

          {(selectedNode.kind === "cache" || selectedNode.kind === "cdn") && (
            <label className="field">
              <span className="field-row">
                <span>Cache hit rate</span>
                <code>{Math.round(selectedNode.cacheHitRate * 100)}%</code>
              </span>
              <input
                type="range"
                min={0}
                max={0.95}
                step={0.05}
                value={selectedNode.cacheHitRate}
                onChange={(e) =>
                  onUpdateNode(selectedNode.id, { cacheHitRate: Number(e.target.value) })
                }
              />
            </label>
          )}
        </div>

        <div className="panel-section">
          <div className="section-title">Resilience &amp; Scaling</div>
          <div className="toggle-row">
            <span className="toggle-label">
              <ShieldAlert size={13} color="#a78bfa" />
              Circuit Breaker
            </span>
            <button
              className={`toggle-btn ${selectedNode.circuitBreakerEnabled ? "on" : ""}`}
              onClick={() =>
                onUpdateNode(selectedNode.id, {
                  circuitBreakerEnabled: !selectedNode.circuitBreakerEnabled,
                })
              }
            >
              {selectedNode.circuitBreakerEnabled
                ? selectedNodeMetrics.circuitState.replace("_", " ").toUpperCase()
                : "OFF"}
            </button>
          </div>

          <label className="field">
            <span className="field-row">
              <span>Max retries</span>
              <code>
                {selectedNode.maxRetries}
                {selectedNodeMetrics.retryAmplificationRps > 0
                  ? ` (+${selectedNodeMetrics.retryAmplificationRps} rps)`
                  : ""}
              </code>
            </span>
            <input
              type="range"
              min={0}
              max={3}
              step={1}
              value={selectedNode.maxRetries}
              onChange={(e) =>
                onUpdateNode(selectedNode.id, { maxRetries: Number(e.target.value) })
              }
            />
          </label>

          <div className="toggle-row">
            <span className="toggle-label">
              <TrendingUp size={13} color="#22d3ee" />
              Auto-Scale (HPA)
            </span>
            <button
              className={`toggle-btn ${selectedNode.autoScale ? "on" : ""}`}
              onClick={() =>
                onUpdateNode(selectedNode.id, { autoScale: !selectedNode.autoScale })
              }
            >
              {selectedNode.autoScale ? "ON" : "OFF"}
            </button>
          </div>

          {selectedNode.autoScale && (
            <label className="field">
              <span className="field-row">
                <span>Max replicas</span>
                <code>x{selectedNode.maxReplicas}</code>
              </span>
              <input
                type="range"
                min={Math.max(2, selectedNode.minReplicas)}
                max={12}
                step={1}
                value={selectedNode.maxReplicas}
                onChange={(e) =>
                  onUpdateNode(selectedNode.id, { maxReplicas: Number(e.target.value) })
                }
              />
            </label>
          )}
        </div>

        <div className="panel-section">
          <div className="section-title">Fault Injection</div>
          <div className="fault-grid">
            {FAULT_OPTIONS.filter(
              (f) =>
                f.id !== "cache_flush" ||
                selectedNode.kind === "cache" ||
                selectedNode.kind === "cdn",
            ).map((opt) => (
              <button
                key={opt.id}
                className={`fault-btn ${opt.id === "none" ? "none" : ""} ${
                  selectedNode.fault === opt.id ? "active" : ""
                }`}
                onClick={() => onUpdateNode(selectedNode.id, { fault: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <button className="btn btn-danger" onClick={() => onDeleteNode(selectedNode.id)}>
          <Trash2 size={14} />
          Delete Node
        </button>
      </aside>
    );
  }

  if (selectedEdge) {
    const srcLabel = nodes.find((n) => n.id === selectedEdge.source)?.label ?? selectedEdge.source;
    const dstLabel = nodes.find((n) => n.id === selectedEdge.target)?.label ?? selectedEdge.target;
    return (
      <aside className="inspector">
        <div className="panel-section">
          <div className="section-title">Link Inspector</div>
          <div className="inspector-title">
            {srcLabel} &rarr; {dstLabel}
          </div>
          <label className="field">
            <span className="field-row">
              <span>Network latency</span>
              <code>{selectedEdge.latencyMs} ms</code>
            </span>
            <input
              type="range"
              min={1}
              max={150}
              step={1}
              value={selectedEdge.latencyMs}
              onChange={(e) => onUpdateEdgeLatency(selectedEdge.id, Number(e.target.value))}
            />
          </label>
        </div>
        <button className="btn btn-danger" onClick={() => onDeleteEdge(selectedEdge.id)}>
          <Trash2 size={14} />
          Delete Link
        </button>
      </aside>
    );
  }

  return (
    <aside className="inspector">
      <div className="panel-section">
        <div className="section-title">System Overview</div>
        <div className="stat-grid">
          <div className="stat-card">
            <div className="stat-k">Topology</div>
            <div className="stat-v" style={{ fontSize: 12 }}>
              {nodes.length}N / {edges.length}L
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-k">SLA Status</div>
            <div className="stat-v" style={{ fontSize: 12 }}>
              {globalMetrics.slaStatus}
            </div>
          </div>
        </div>
        {globalMetrics.bottleneckReason ? (
          <div
            className={`bottleneck-box ${
              globalMetrics.slaStatus === "BREACHED" ? "critical" : ""
            }`}
          >
            <strong>Active Bottleneck:</strong> {globalMetrics.bottleneckReason}
          </div>
        ) : globalMetrics.slaStatus !== "PASSING" ? (
          <div className="bottleneck-box">
            <strong>Recovering:</strong> Rolling 6s latency window is stabilizing back toward SLA.
          </div>
        ) : (
          <p className="hint-text">
            All services are operating with healthy headroom. Try raising Traffic RPS, enabling
            Circuit Breakers, or triggering a Chaos scenario.
          </p>
        )}
      </div>

      <div className="panel-section">
        <div className="section-title">Live Incident Feed</div>
        <div className="incident-feed">
          {events.slice(0, 6).map((ev) => (
            <div key={ev.id} className="incident-item">
              <span className="dot" style={{ background: EVENT_COLORS[ev.severity] }} />
              <span>
                <span className="incident-time">{ev.timestampSec.toFixed(1)}s</span>
                {ev.message}
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="panel-section">
        <div className="section-title">Keyboard Shortcuts</div>
        <div className="shortcut-list">
          <div className="shortcut-row">
            <span>Pause / Resume</span>
            <kbd>Space</kbd>
          </div>
          <div className="shortcut-row">
            <span>Undo / Redo</span>
            <kbd>Ctrl+Z / Y</kbd>
          </div>
          <div className="shortcut-row">
            <span>Connect mode</span>
            <kbd>C</kbd>
          </div>
          <div className="shortcut-row">
            <span>Reset preset</span>
            <kbd>R</kbd>
          </div>
          <div className="shortcut-row">
            <span>Delete selected</span>
            <kbd>Del</kbd>
          </div>
        </div>
      </div>
    </aside>
  );
}

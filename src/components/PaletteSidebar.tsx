import {
  Flame,
  Link2,
  MousePointer2,
  ShieldCheck,
  Skull,
  Zap,
} from "lucide-react";
import { NODE_DEFAULTS, NODE_KINDS } from "../engine/presets";
import type { ChaosScenario, NodeKind } from "../engine/types";

interface PaletteSidebarProps {
  mode: "select" | "connect";
  onChangeMode: (mode: "select" | "connect") => void;
  onAddNode: (kind: NodeKind) => void;
  onTriggerChaos: (scenario: ChaosScenario) => void;
}

export function PaletteSidebar({
  mode,
  onChangeMode,
  onAddNode,
  onTriggerChaos,
}: PaletteSidebarProps) {
  return (
    <aside className="sidebar">
      <div className="panel-section">
        <div className="section-title">Interaction Mode</div>
        <div className="mode-grid">
          <button
            className={`mode-btn ${mode === "select" ? "active" : ""}`}
            onClick={() => onChangeMode("select")}
          >
            <MousePointer2 size={13} />
            Select
          </button>
          <button
            className={`mode-btn ${mode === "connect" ? "active" : ""}`}
            onClick={() => onChangeMode("connect")}
          >
            <Link2 size={13} />
            Connect
          </button>
        </div>
        <p className="hint-text">
          {mode === "connect"
            ? "Click a source node, then a target node to wire a new link."
            : "Drag nodes to rearrange. Click any node or link to inspect and tune."}
        </p>
      </div>

      <div className="panel-section">
        <div className="section-title">Add Component</div>
        <div className="node-palette">
          {NODE_KINDS.map((kind) => {
            const spec = NODE_DEFAULTS[kind];
            return (
              <button
                key={kind}
                className="palette-item"
                onClick={() => onAddNode(kind)}
              >
                <span
                  className="palette-code"
                  style={{
                    color: spec.color,
                    background: `${spec.color}22`,
                  }}
                >
                  {spec.shortCode}
                </span>
                <span className="palette-label">{spec.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="panel-section">
        <div className="section-title">Chaos Engineering</div>
        <div className="chaos-list">
          <button className="chaos-btn danger" onClick={() => onTriggerChaos("kill_db")}>
            <Skull size={14} color="#f43f5e" />
            Kill Primary DB
          </button>
          <button className="chaos-btn" onClick={() => onTriggerChaos("flush_cache")}>
            <Flame size={14} color="#f59e0b" />
            Flush Cache Layer
          </button>
          <button className="chaos-btn" onClick={() => onTriggerChaos("spike")}>
            <Zap size={14} color="#22d3ee" />
            Traffic Surge (3x)
          </button>
          <button className="chaos-btn safe" onClick={() => onTriggerChaos("clear")}>
            <ShieldCheck size={14} color="#34d399" />
            Clear All Faults
          </button>
        </div>
      </div>
    </aside>
  );
}

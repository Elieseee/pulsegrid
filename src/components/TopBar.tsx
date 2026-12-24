import { Check, Download, Pause, Play, Redo2, RotateCcw, Share2, Undo2 } from "lucide-react";
import { useState } from "react";
import { PRESET_TOPOLOGIES } from "../engine/presets";
import type { TrafficPattern } from "../engine/types";

interface TopBarProps {
  activePresetId: string;
  onSelectPreset: (presetId: string) => void;
  isRunning: boolean;
  onToggleRun: () => void;
  onReset: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  targetRps: number;
  onChangeRps: (rps: number) => void;
  trafficPattern: TrafficPattern;
  onChangePattern: (pattern: TrafficPattern) => void;
  onShare: () => Promise<void>;
  onOpenExport: () => void;
}

const PATTERNS: ReadonlyArray<{ id: TrafficPattern; label: string }> = [
  { id: "steady", label: "Steady" },
  { id: "spike", label: "Spike" },
  { id: "wave", label: "Wave" },
  { id: "stress", label: "Stress" },
];

export function TopBar({
  activePresetId,
  onSelectPreset,
  isRunning,
  onToggleRun,
  onReset,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  targetRps,
  onChangeRps,
  trafficPattern,
  onChangePattern,
  onShare,
  onOpenExport,
}: TopBarProps) {
  const [shared, setShared] = useState(false);

  async function handleShareClick() {
    await onShare();
    setShared(true);
    setTimeout(() => setShared(false), 1800);
  }

  return (
    <header className="topbar">
      <div className="brand">
        <span className={`brand-dot ${isRunning ? "" : "paused"}`} />
        <span className="brand-name">PulseGrid</span>
        <span className="brand-tag">v2.0</span>
      </div>

      <div className="topbar-group">
        <select
          className="select-input"
          aria-label="Architecture preset"
          value={activePresetId}
          onChange={(e) => onSelectPreset(e.target.value)}
        >
          {PRESET_TOPOLOGIES.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.name}
            </option>
          ))}
        </select>

        <button className="btn btn-primary" onClick={onToggleRun} title="Pause / Run (Space)">
          {isRunning ? <Pause size={14} /> : <Play size={14} />}
          {isRunning ? "Pause" : "Run"}
        </button>

        <button
          className="btn btn-icon"
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo (Ctrl+Z)"
          aria-label="Undo"
        >
          <Undo2 size={14} />
        </button>
        <button
          className="btn btn-icon"
          onClick={onRedo}
          disabled={!canRedo}
          title="Redo (Ctrl+Shift+Z)"
          aria-label="Redo"
        >
          <Redo2 size={14} />
        </button>

        <button className="btn btn-icon" onClick={onReset} title="Reset preset (R)" aria-label="Reset">
          <RotateCcw size={14} />
        </button>
      </div>

      <div className="topbar-group">
        <div className="rps-control">
          <span className="rps-label">Traffic</span>
          <input
            type="range"
            min={50}
            max={2000}
            step={10}
            value={targetRps}
            aria-label="Target RPS"
            onChange={(e) => onChangeRps(Number(e.target.value))}
          />
          <span className="rps-value">{targetRps} rps</span>
        </div>

        <div className="segmented" role="group" aria-label="Traffic pattern">
          {PATTERNS.map((p) => (
            <button
              key={p.id}
              className={`seg-btn ${trafficPattern === p.id ? "active" : ""}`}
              onClick={() => onChangePattern(p.id)}
            >
              {p.label}
            </button>
          ))}
        </div>

        <button className="btn" onClick={handleShareClick} title="Copy shareable topology URL">
          {shared ? <Check size={14} color="#34d399" /> : <Share2 size={14} />}
          {shared ? "Copied" : "Share"}
        </button>

        <button className="btn" onClick={onOpenExport}>
          <Download size={14} />
          Export
        </button>
      </div>
    </header>
  );
}

import { Download, Pause, Play, RotateCcw } from "lucide-react";
import { PRESET_TOPOLOGIES } from "../engine/presets";
import type { TrafficPattern } from "../engine/types";

interface TopBarProps {
  activePresetId: string;
  onSelectPreset: (presetId: string) => void;
  isRunning: boolean;
  onToggleRun: () => void;
  onReset: () => void;
  targetRps: number;
  onChangeRps: (rps: number) => void;
  trafficPattern: TrafficPattern;
  onChangePattern: (pattern: TrafficPattern) => void;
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
  targetRps,
  onChangeRps,
  trafficPattern,
  onChangePattern,
  onOpenExport,
}: TopBarProps) {
  return (
    <header className="topbar">
      <div className="brand">
        <span className={`brand-dot ${isRunning ? "" : "paused"}`} />
        <span className="brand-name">PulseGrid</span>
        <span className="brand-tag">SIM</span>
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

        <button className="btn btn-primary" onClick={onToggleRun} title="Space">
          {isRunning ? <Pause size={14} /> : <Play size={14} />}
          {isRunning ? "Pause" : "Run"}
        </button>

        <button className="btn" onClick={onReset} title="Reset preset (R)">
          <RotateCcw size={14} />
          Reset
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

        <button className="btn" onClick={onOpenExport}>
          <Download size={14} />
          Export
        </button>
      </div>
    </header>
  );
}

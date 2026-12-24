import { useCallback, useEffect, useRef, useState } from "react";
import { CanvasStage } from "./components/CanvasStage";
import { ExportModal } from "./components/ExportModal";
import { InspectorPanel } from "./components/InspectorPanel";
import { PaletteSidebar } from "./components/PaletteSidebar";
import { TelemetryDock } from "./components/TelemetryDock";
import { TopBar } from "./components/TopBar";
import { getPresetById, PRESET_TOPOLOGIES } from "./engine/presets";
import {
  addEdge,
  addNode,
  applyChaosScenario,
  createInitialState,
  moveNode,
  removeEdge,
  removeNode,
  stepSimulation,
  updateNode,
} from "./engine/simulator";
import type {
  ChaosScenario,
  NodeKind,
  SimEdge,
  SimNode,
  SimulationState,
  TrafficPattern,
} from "./engine/types";

export function App() {
  const initialPreset = PRESET_TOPOLOGIES[0];
  const simRef = useRef<SimulationState>(createInitialState(initialPreset));
  const [, setTick] = useState(0);

  const [activePresetId, setActivePresetId] = useState(initialPreset.id);
  const [isRunning, setIsRunning] = useState(true);
  const [mode, setMode] = useState<"select" | "connect">("select");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const bump = useCallback(() => setTick((n) => (n + 1) % 1000000), []);

  // Main 60 FPS simulation step loop; UI re-renders at ~12 Hz for silky sparklines without thrash.
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let uiAccum = 0;

    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
      lastTime = now;

      if (isRunning) {
        simRef.current = stepSimulation(simRef.current, dt);
        uiAccum += dt;
        if (uiAccum >= 0.085) {
          uiAccum = 0;
          bump();
        }
      }
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isRunning, bump]);

  const handleSelectPreset = useCallback(
    (presetId: string) => {
      const preset = getPresetById(presetId);
      simRef.current = createInitialState(preset);
      setActivePresetId(preset.id);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setMode("select");
      bump();
    },
    [bump],
  );

  const handleReset = useCallback(() => {
    handleSelectPreset(activePresetId);
  }, [activePresetId, handleSelectPreset]);

  const handleChangeRps = useCallback(
    (rps: number) => {
      simRef.current = { ...simRef.current, targetRps: rps };
      bump();
    },
    [bump],
  );

  const handleChangePattern = useCallback(
    (pattern: TrafficPattern) => {
      simRef.current = { ...simRef.current, trafficPattern: pattern };
      bump();
    },
    [bump],
  );

  const handleAddNode = useCallback(
    (kind: NodeKind) => {
      const offset = (simRef.current.nodes.length % 5) * 28;
      const { state, nodeId } = addNode(simRef.current, kind, 480 + offset, 250 + offset);
      simRef.current = state;
      setSelectedNodeId(nodeId);
      setSelectedEdgeId(null);
      setMode("select");
      bump();
    },
    [bump],
  );

  const handleMoveNode = useCallback((id: string, x: number, y: number) => {
    simRef.current = moveNode(simRef.current, id, x, y);
  }, []);

  const handleUpdateNode = useCallback(
    (id: string, patch: Partial<Omit<SimNode, "id">>) => {
      simRef.current = updateNode(simRef.current, id, patch);
      bump();
    },
    [bump],
  );

  const handleDeleteNode = useCallback(
    (id: string) => {
      simRef.current = removeNode(simRef.current, id);
      setSelectedNodeId(null);
      bump();
    },
    [bump],
  );

  const handleConnectNodes = useCallback(
    (sourceId: string, targetId: string) => {
      simRef.current = addEdge(simRef.current, sourceId, targetId, 6);
      setSelectedNodeId(null);
      setMode("select");
      bump();
    },
    [bump],
  );

  const handleUpdateEdgeLatency = useCallback(
    (edgeId: string, latencyMs: number) => {
      const edges = simRef.current.edges.map((e) =>
        e.id === edgeId ? { ...e, latencyMs } : e,
      );
      simRef.current = { ...simRef.current, edges };
      bump();
    },
    [bump],
  );

  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      simRef.current = removeEdge(simRef.current, edgeId);
      setSelectedEdgeId(null);
      bump();
    },
    [bump],
  );

  const handleTriggerChaos = useCallback(
    (scenario: ChaosScenario) => {
      simRef.current = applyChaosScenario(simRef.current, scenario);
      bump();
    },
    [bump],
  );

  const handleImport = useCallback(
    (nodes: SimNode[], edges: SimEdge[]) => {
      const base = createInitialState({
        id: "custom",
        name: "Custom Topology",
        description: "",
        defaultRps: simRef.current.targetRps,
        nodes,
        edges,
      });
      simRef.current = base;
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      bump();
    },
    [bump],
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT")
      ) {
        return;
      }
      if (e.code === "Space") {
        e.preventDefault();
        setIsRunning((prev) => !prev);
      } else if (e.key === "r" || e.key === "R") {
        handleReset();
      } else if (e.key === "c" || e.key === "C") {
        setMode((prev) => (prev === "connect" ? "select" : "connect"));
        setSelectedNodeId(null);
      } else if (e.key === "Escape") {
        setExportOpen(false);
        setMode("select");
        setSelectedNodeId(null);
        setSelectedEdgeId(null);
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedNodeId) handleDeleteNode(selectedNodeId);
        else if (selectedEdgeId) handleDeleteEdge(selectedEdgeId);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedNodeId, selectedEdgeId, handleDeleteNode, handleDeleteEdge, handleReset]);

  const sim = simRef.current;
  const selectedNode = selectedNodeId
    ? (sim.nodes.find((n) => n.id === selectedNodeId) ?? null)
    : null;
  const selectedNodeMetrics = selectedNode ? (sim.nodeMetrics[selectedNode.id] ?? null) : null;
  const selectedEdge = selectedEdgeId
    ? (sim.edges.find((e) => e.id === selectedEdgeId) ?? null)
    : null;
  const activePreset = getPresetById(activePresetId);

  return (
    <div className="app-shell">
      <TopBar
        activePresetId={activePresetId}
        onSelectPreset={handleSelectPreset}
        isRunning={isRunning}
        onToggleRun={() => setIsRunning((prev) => !prev)}
        onReset={handleReset}
        targetRps={sim.targetRps}
        onChangeRps={handleChangeRps}
        trafficPattern={sim.trafficPattern}
        onChangePattern={handleChangePattern}
        onOpenExport={() => setExportOpen(true)}
      />

      <div className="workspace">
        <PaletteSidebar
          mode={mode}
          onChangeMode={(next) => {
            setMode(next);
            if (next === "connect") setSelectedNodeId(null);
          }}
          onAddNode={handleAddNode}
          onTriggerChaos={handleTriggerChaos}
        />

        <CanvasStage
          simRef={simRef}
          selectedNodeId={selectedNodeId}
          selectedEdgeId={selectedEdgeId}
          mode={mode}
          connectSourceId={mode === "connect" ? selectedNodeId : null}
          onSelectNode={(id) => {
            setSelectedNodeId(id);
            setSelectedEdgeId(null);
          }}
          onSelectEdge={(id) => {
            setSelectedEdgeId(id);
            setSelectedNodeId(null);
          }}
          onMoveNode={handleMoveNode}
          onConnectNodes={handleConnectNodes}
        />

        <InspectorPanel
          selectedNode={selectedNode}
          selectedNodeMetrics={selectedNodeMetrics}
          selectedEdge={selectedEdge}
          nodes={sim.nodes}
          globalMetrics={sim.globalMetrics}
          onUpdateNode={handleUpdateNode}
          onDeleteNode={handleDeleteNode}
          onUpdateEdgeLatency={handleUpdateEdgeLatency}
          onDeleteEdge={handleDeleteEdge}
        />
      </div>

      <TelemetryDock metrics={sim.globalMetrics} history={sim.history} />

      {exportOpen && (
        <ExportModal
          nodes={sim.nodes}
          edges={sim.edges}
          nodeMetrics={sim.nodeMetrics}
          presetName={activePreset.name}
          onClose={() => setExportOpen(false)}
          onImport={handleImport}
        />
      )}
    </div>
  );
}

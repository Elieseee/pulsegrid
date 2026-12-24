import { useCallback, useEffect, useRef, useState } from "react";
import { CanvasStage } from "./components/CanvasStage";
import { ExportModal } from "./components/ExportModal";
import { InspectorPanel } from "./components/InspectorPanel";
import { PaletteSidebar } from "./components/PaletteSidebar";
import { TelemetryDock } from "./components/TelemetryDock";
import { TopBar } from "./components/TopBar";
import { decodeTopologyFromHash, encodeTopologyToHash } from "./engine/exporters";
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

interface TopologySnapshot {
  nodes: SimNode[];
  edges: SimEdge[];
  targetRps: number;
}

function captureSnapshot(state: SimulationState): TopologySnapshot {
  return {
    nodes: state.nodes.map((n) => ({ ...n })),
    edges: state.edges.map((e) => ({ ...e })),
    targetRps: state.targetRps,
  };
}

function loadInitialSimulation(): { state: SimulationState; presetId: string } {
  const fromHash = decodeTopologyFromHash(window.location.hash);
  if (fromHash) {
    return {
      presetId: PRESET_TOPOLOGIES[0].id,
      state: createInitialState({
        id: "shared",
        name: "Shared Topology",
        description: "",
        defaultRps: fromHash.targetRps,
        nodes: fromHash.nodes,
        edges: fromHash.edges,
      }),
    };
  }
  const initialPreset = PRESET_TOPOLOGIES[0];
  return {
    presetId: initialPreset.id,
    state: createInitialState(initialPreset),
  };
}

export function App() {
  const initial = useRef(loadInitialSimulation()).current;
  const simRef = useRef<SimulationState>(initial.state);
  const pastRef = useRef<TopologySnapshot[]>([]);
  const futureRef = useRef<TopologySnapshot[]>([]);
  const [, setTick] = useState(0);

  const [activePresetId, setActivePresetId] = useState(initial.presetId);
  const [presetVersion, setPresetVersion] = useState(0);
  const [isRunning, setIsRunning] = useState(true);
  const [mode, setMode] = useState<"select" | "connect">("select");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);

  const bump = useCallback(() => setTick((n) => (n + 1) % 1000000), []);

  const pushUndo = useCallback(() => {
    pastRef.current.push(captureSnapshot(simRef.current));
    if (pastRef.current.length > 30) pastRef.current.shift();
    futureRef.current = [];
  }, []);

  const restoreSnapshot = useCallback(
    (snap: TopologySnapshot) => {
      const rebuilt = createInitialState({
        id: activePresetId,
        name: getPresetById(activePresetId).name,
        description: "",
        defaultRps: snap.targetRps,
        nodes: snap.nodes,
        edges: snap.edges,
      });
      simRef.current = rebuilt;
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      bump();
    },
    [activePresetId, bump],
  );

  const handleUndo = useCallback(() => {
    const prev = pastRef.current.pop();
    if (!prev) return;
    futureRef.current.push(captureSnapshot(simRef.current));
    restoreSnapshot(prev);
  }, [restoreSnapshot]);

  const handleRedo = useCallback(() => {
    const next = futureRef.current.pop();
    if (!next) return;
    pastRef.current.push(captureSnapshot(simRef.current));
    restoreSnapshot(next);
  }, [restoreSnapshot]);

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
      pushUndo();
      const preset = getPresetById(presetId);
      simRef.current = createInitialState(preset);
      setActivePresetId(preset.id);
      setPresetVersion((v) => v + 1);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      setMode("select");
      bump();
    },
    [bump, pushUndo],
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
      pushUndo();
      const offset = (simRef.current.nodes.length % 5) * 28;
      const { state, nodeId } = addNode(simRef.current, kind, 480 + offset, 250 + offset);
      simRef.current = state;
      setSelectedNodeId(nodeId);
      setSelectedEdgeId(null);
      setMode("select");
      bump();
    },
    [bump, pushUndo],
  );

  const handleMoveNode = useCallback((id: string, x: number, y: number) => {
    simRef.current = moveNode(simRef.current, id, x, y);
  }, []);

  const handleMoveNodeEnd = useCallback(() => {
    pushUndo();
    bump();
  }, [bump, pushUndo]);

  const handleUpdateNode = useCallback(
    (id: string, patch: Partial<Omit<SimNode, "id">>) => {
      pushUndo();
      simRef.current = updateNode(simRef.current, id, patch);
      bump();
    },
    [bump, pushUndo],
  );

  const handleDeleteNode = useCallback(
    (id: string) => {
      pushUndo();
      simRef.current = removeNode(simRef.current, id);
      setSelectedNodeId(null);
      bump();
    },
    [bump, pushUndo],
  );

  const handleConnectNodes = useCallback(
    (sourceId: string, targetId: string) => {
      pushUndo();
      simRef.current = addEdge(simRef.current, sourceId, targetId, 6);
      setSelectedNodeId(null);
      setMode("select");
      bump();
    },
    [bump, pushUndo],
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
      pushUndo();
      simRef.current = removeEdge(simRef.current, edgeId);
      setSelectedEdgeId(null);
      bump();
    },
    [bump, pushUndo],
  );

  const handleTriggerChaos = useCallback(
    (scenario: ChaosScenario) => {
      pushUndo();
      simRef.current = applyChaosScenario(simRef.current, scenario);
      bump();
    },
    [bump, pushUndo],
  );

  const handleShare = useCallback(async () => {
    const hash = encodeTopologyToHash(
      simRef.current.nodes,
      simRef.current.edges,
      simRef.current.targetRps,
    );
    window.history.replaceState(null, "", hash);
    try {
      await navigator.clipboard.writeText(window.location.href);
    } catch {
      // Hash is still updated in address bar even if clipboard API is denied.
    }
  }, []);

  const handleImport = useCallback(
    (nodes: SimNode[], edges: SimEdge[]) => {
      pushUndo();
      const base = createInitialState({
        id: "custom",
        name: "Custom Topology",
        description: "",
        defaultRps: simRef.current.targetRps,
        nodes,
        edges,
      });
      simRef.current = base;
      setPresetVersion((v) => v + 1);
      setSelectedNodeId(null);
      setSelectedEdgeId(null);
      bump();
    },
    [bump, pushUndo],
  );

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
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") {
        e.preventDefault();
        handleRedo();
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
  }, [
    selectedNodeId,
    selectedEdgeId,
    handleDeleteNode,
    handleDeleteEdge,
    handleReset,
    handleUndo,
    handleRedo,
  ]);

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
        canUndo={pastRef.current.length > 0}
        canRedo={futureRef.current.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        targetRps={sim.targetRps}
        onChangeRps={handleChangeRps}
        trafficPattern={sim.trafficPattern}
        onChangePattern={handleChangePattern}
        onShare={handleShare}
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
          presetVersion={presetVersion}
          selectedNodeId={selectedNodeId}
          selectedEdgeId={selectedEdgeId}
          mode={mode}
          connectSourceId={mode === "connect" ? selectedNodeId : null}
          bottleneckNodeId={sim.globalMetrics.bottleneckNodeId}
          bottleneckReason={sim.globalMetrics.bottleneckReason}
          slaStatus={sim.globalMetrics.slaStatus}
          surgeRemainingSec={sim.surgeRemainingSec}
          onSelectNode={(id) => {
            setSelectedNodeId(id);
            setSelectedEdgeId(null);
          }}
          onSelectEdge={(id) => {
            setSelectedEdgeId(id);
            setSelectedNodeId(null);
          }}
          onMoveNode={handleMoveNode}
          onMoveNodeEnd={handleMoveNodeEnd}
          onConnectNodes={handleConnectNodes}
        />

        <InspectorPanel
          selectedNode={selectedNode}
          selectedNodeMetrics={selectedNodeMetrics}
          selectedEdge={selectedEdge}
          nodes={sim.nodes}
          edges={sim.edges}
          globalMetrics={sim.globalMetrics}
          events={sim.events}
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

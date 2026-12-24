import { Check, Copy, Download, Upload, X } from "lucide-react";
import { useMemo, useState } from "react";
import { exportMermaidDiagram, exportTopologyJson, importTopologyJson } from "../engine/exporters";
import type { NodeRuntimeMetrics, SimEdge, SimNode } from "../engine/types";

interface ExportModalProps {
  nodes: readonly SimNode[];
  edges: readonly SimEdge[];
  nodeMetrics: Record<string, NodeRuntimeMetrics>;
  presetName: string;
  onClose: () => void;
  onImport: (nodes: SimNode[], edges: SimEdge[]) => void;
}

export function ExportModal({
  nodes,
  edges,
  nodeMetrics,
  presetName,
  onClose,
  onImport,
}: ExportModalProps) {
  const [tab, setTab] = useState<"mermaid" | "json">("mermaid");
  const [copied, setCopied] = useState(false);
  const [importDraft, setImportDraft] = useState("");
  const [importError, setImportError] = useState<string | null>(null);

  const mermaidText = useMemo(
    () => exportMermaidDiagram(nodes, edges, nodeMetrics),
    [nodes, edges, nodeMetrics],
  );
  const jsonText = useMemo(
    () => exportTopologyJson(nodes, edges, presetName),
    [nodes, edges, presetName],
  );

  const activeText = tab === "mermaid" ? mermaidText : jsonText;

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(activeText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  function handleDownload() {
    const blob = new Blob([jsonText], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "pulsegrid-topology.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleImport() {
    try {
      const parsed = importTopologyJson(importDraft || jsonText);
      setImportError(null);
      onImport(parsed.nodes, parsed.edges);
      onClose();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : "Failed to import JSON.");
    }
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-modal-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="segmented" role="tablist" aria-label="Export format">
            <button
              id="export-modal-title"
              role="tab"
              aria-selected={tab === "mermaid"}
              className={`seg-btn ${tab === "mermaid" ? "active" : ""}`}
              onClick={() => setTab("mermaid")}
            >
              Mermaid Diagram
            </button>
            <button
              role="tab"
              aria-selected={tab === "json"}
              className={`seg-btn ${tab === "json" ? "active" : ""}`}
              onClick={() => {
                setTab("json");
                if (!importDraft) setImportDraft(jsonText);
              }}
            >
              Topology JSON
            </button>
          </div>
          <button className="btn btn-sm" onClick={onClose} aria-label="Close modal">
            <X size={14} />
          </button>
        </div>

        <div className="modal-body">
          {tab === "mermaid" ? (
            <>
              <p className="hint-text">
                Paste directly into GitHub READMEs, Pull Requests, or Notion documentation.
              </p>
              <textarea className="code-area" readOnly value={mermaidText} aria-label="Mermaid diagram output" />
            </>
          ) : (
            <>
              <p className="hint-text">
                Edit or paste a PulseGrid JSON topology (v1 or v2) to import it onto the canvas.
              </p>
              <textarea
                className="code-area editable"
                aria-label="Topology JSON editor"
                value={importDraft || jsonText}
                onChange={(e) => {
                  setImportDraft(e.target.value);
                  setImportError(null);
                }}
              />
              {importError && <div className="error-banner">{importError}</div>}
            </>
          )}
        </div>

        <div className="modal-footer">
          <button className="btn" onClick={handleCopy}>
            {copied ? <Check size={14} color="#34d399" /> : <Copy size={14} />}
            {copied ? "Copied" : "Copy"}
          </button>
          {tab === "json" && (
            <>
              <button className="btn" onClick={handleDownload}>
                <Download size={14} />
                Download .json
              </button>
              <button className="btn btn-primary" onClick={handleImport}>
                <Upload size={14} />
                Import JSON
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

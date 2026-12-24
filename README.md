# PulseGrid

[![CI & Pages](https://github.com/Elieseee/pulsegrid/actions/workflows/ci.yml/badge.svg)](https://github.com/Elieseee/pulsegrid/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/demo-live-06b6d4?logo=githubpages&logoColor=white)](https://elieseee.github.io/pulsegrid/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React 19](https://img.shields.io/badge/React-19-20232A?logo=react&logoColor=61DAFB)](https://react.dev/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**PulseGrid v2.0** is an interactive distributed systems and API traffic simulator running at 60 FPS in the browser. Design microservice topologies, inject chaos engineering faults, experiment with **Circuit Breakers**, **Retry Storms**, and **HPA Auto-Scaling**, watch real-time `p50 / p95 / p99` latency telemetry, share live topologies by URL, and export directly to **Mermaid** or **JSON**.

**[Open Live Demo](https://elieseee.github.io/pulsegrid/)**

![PulseGrid v2.0 live simulation screenshot](docs/screenshots/pulsegrid-v2-live.png)

---

## Key Features

### Distributed Systems Simulation Engine
- **Circuit Breaker State Machine** — Enable per-node Circuit Breakers (`CLOSED → OPEN → HALF-OPEN → CLOSED`) that fast-fail downstream outages in `2 ms` to prevent cascading failures, visually highlighted with `CB OPEN` badges and dashed violet links.
- **Retry Amplification & Storms** — Configure `0–3` retries per service and watch how retry storms cushion mild transient drops while amplifying downstream traffic during sustained failures.
- **HPA Horizontal Auto-Scaling** — Enable elastic auto-scaling with configurable `min/max` replicas; services scale up automatically past 78% utilization and scale back down below 35%.
- **Non-Linear Queuing & Cache Short-Circuiting** — M/M/1-inspired latency saturation curves, replica division, Redis/CDN cache hit short-circuiting, round-robin load balancing, and overload shedding.
- **Time-Decayed Telemetry & SLA** — Rolling 6-second latency window (`p50 / p95 / p99`), live `SLA` indicator (`PASSING` / `DEGRADED` / `BREACHED`), instant 3× traffic surges, and automatic bottleneck detection.

### Interactive Workspace & Observability
- **High-DPI 60 FPS Canvas** — Smart horizontal/vertical Bezier port routing, smooth mouse-wheel **Zoom**, background **Pan**, drag-and-drop nodes, interactive edge wiring, and automatic resize fitting.
- **Chaos Engineering & Incident Feed** — One-click incidents (`Kill Primary DB`, `Flush Cache Layer`, `Traffic Surge 3x`, `Clear All Faults`), per-node fault injection, a **persistent clickable incident banner**, and a timestamped **Live Incident Feed**.
- **Undo / Redo & Shareable URLs** — Full `Ctrl+Z` / `Ctrl+Shift+Z` topology history stack plus one-click **Share** encoding your architecture directly into a compact `#topo=...` URL hash.
- **Mermaid & JSON Export / Import** — Copy clean `flowchart LR` Mermaid diagrams (with replica counts, health states, and `CB OPEN` annotations), download JSON snapshots, or import v1/v2 JSON topologies with validation.

---

## Built-In Architecture Presets

| Preset | Default RPS | Resilience Highlights |
|---|---:|---|
| **E-Commerce Microservices** | `420` | Gateway + Order Service Circuit Breakers, Catalog API HPA, Redis cache, Kafka queue |
| **AI Inference Pipeline** | `260` | Prompt Router Circuit Breaker, Semantic Cache, RAG Retriever retries, LLM GPU Pool HPA |
| **High-Throughput Event Streaming** | `680` | IoT producers, partitioned LB, Stream Broker, Aggregator HPA, Alert Engine CB, TSDB |
| **Resilient Multi-AZ Web App** | `500` | Global CDN, Multi-AZ LB Circuit Breaker, dual AZ HPA clusters, Redis & read replica split |

---

## Keyboard Shortcuts

| Key | Action |
|---|---|
| `Space` | Pause / Resume simulation |
| `Ctrl+Z` / `Cmd+Z` | Undo topology change |
| `Ctrl+Shift+Z` / `Ctrl+Y` | Redo topology change |
| `C` | Toggle Connect mode (wire nodes) |
| `R` | Reset current preset |
| `Delete` / `Backspace` | Delete selected node or edge |
| `Escape` | Cancel connection or close modal |
| Mouse Wheel | Zoom around cursor |
| Drag empty canvas | Pan viewport |

---

## Architecture

```text
src/
├── engine/              # Pure TypeScript simulation core (zero DOM/React deps)
│   ├── types.ts         # Topology, circuit breaker, incident event & telemetry models
│   ├── presets.ts       # Component defaults & 4 production architecture presets
│   ├── metrics.ts       # Percentiles, traffic patterns, surge & queuing latency curves
│   ├── simulator.ts     # Immutable step engine, CB state machine, retries & HPA
│   └── exporters.ts     # v1/v2 JSON, URL hash share codec & Mermaid generator
└── components/          # React 19 + high-DPI HTML5 Canvas UI
    ├── TopBar.tsx       # Presets, playback, Undo/Redo, RPS slider, Share & Export
    ├── PaletteSidebar.tsx  # Mode toggle, component library & Chaos Engineering
    ├── CanvasStage.tsx  # Smart-routed Bezier canvas, zoom/pan & incident banner
    ├── InspectorPanel.tsx  # Live metrics, resilience/HPA controls & incident feed
    ├── TelemetryDock.tsx   # SLA status, percentiles & rolling SVG sparklines
    └── ExportModal.tsx  # Accessible dialog for Mermaid copy & JSON export/import
```

---

## Local Development

```bash
git clone https://github.com/Elieseee/pulsegrid.git
cd pulsegrid
npm install
npm run dev
```

Verify locally:

```bash
npm run typecheck
npm test
npm run build
```

## License

Released under the [MIT License](LICENSE).

# PulseGrid

[![CI & Pages](https://github.com/Elieseee/pulsegrid/actions/workflows/ci.yml/badge.svg)](https://github.com/Elieseee/pulsegrid/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/demo-live-06b6d4?logo=githubpages&logoColor=white)](https://elieseee.github.io/pulsegrid/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React 19](https://img.shields.io/badge/React-19-20232A?logo=react&logoColor=61DAFB)](https://react.dev/)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**PulseGrid** is an interactive distributed systems and API traffic simulator running entirely in your browser at 60 FPS. Design service topologies, crank up request throughput, inject chaos engineering faults, observe real-time `p50 / p95 / p99` latency saturation, pinpoint bottlenecks, and export your architecture directly to **Mermaid** or **JSON**.

**[Open Live Demo](https://elieseee.github.io/pulsegrid/)**

---

## Key Features

- **Real-Time Traffic Simulation** — Deterministic pure TypeScript simulation engine modeling non-linear queuing latency curves, replica horizontal scaling, cache hit short-circuiting, round-robin load balancing, and overload shedding.
- **4 Realistic Architecture Presets** — Switch instantly between production-style blueprints and customize every node or edge live.
- **High-DPI 60 FPS Canvas** — Drag components, wire new connections interactively, auto-fit the viewport, and watch color-coded packets (`OK`, `Cached`, `Slow`, `Error`) flow across Bezier links with live utilization bars.
- **Chaos Engineering Suite** — Trigger one-click incidents (`Kill Primary DB`, `Flush Cache Layer`, `Traffic Surge 3x`, `Clear Faults`) or inject per-node faults (`Outage`, `Latency +320ms`, `Packet Loss 35%`, `Cache Flush`).
- **Live Observability Dock** — Continuous `SLA` status (`PASSING` / `DEGRADED` / `BREACHED`), throughput, success rate, `p50 / p95 / p99` latency percentiles, automatic bottleneck detection, and smooth SVG sparklines.
- **Mermaid & JSON Export / Import** — Copy clean `flowchart LR` Mermaid diagrams (including node health states), download topology JSON snapshots, or paste custom JSON topologies with strict validation.

---

## Built-In Architecture Presets

| Preset | Default RPS | Highlights |
|---|---:|---|
| **E-Commerce Microservices** | `420` | CDN, API Gateway, LB, Auth/Catalog/Order services, Redis cache, Kafka queue, fulfillment workers |
| **AI Inference Pipeline** | `260` | Prompt router, semantic cache, vector DB, LLM inference pool, async eval queue, analytics store |
| **High-Throughput Event Streaming** | `680` | IoT producers, ingest gateway, stream broker queue, aggregator & alert workers, hot cache, TSDB |
| **Resilient Multi-AZ Web App** | `500` | Global edge CDN, multi-AZ load balancer, dual app clusters, Redis cluster, read replica & primary DB |

---

## Keyboard Shortcuts

| Key | Action |
|---|---|
| `Space` | Pause / Resume simulation |
| `C` | Toggle Connect mode (wire nodes) |
| `R` | Reset current preset |
| `Delete` / `Backspace` | Delete selected node or edge |
| `Escape` | Cancel connection or close modal |

---

## Architecture

```text
src/
├── engine/              # Pure TypeScript simulation core (zero DOM/React deps)
│   ├── types.ts         # Strictly typed topology, packet, fault & telemetry models
│   ├── presets.ts       # Component defaults & 4 production architecture presets
│   ├── metrics.ts       # Percentiles, traffic patterns, queuing curves & SLA rules
│   ├── simulator.ts     # Immutable step engine & chaos mutation helpers
│   └── exporters.ts     # Validated JSON import/export & Mermaid generator
└── components/          # React 19 + high-DPI HTML5 Canvas UI
    ├── TopBar.tsx       # Presets, playback controls, RPS slider & traffic patterns
    ├── PaletteSidebar.tsx  # Mode toggle, node library & Chaos Engineering panel
    ├── CanvasStage.tsx  # Interactive 60 FPS Bezier topology canvas
    ├── InspectorPanel.tsx  # Node/edge live metrics, config sliders & fault injection
    ├── TelemetryDock.tsx   # SLA status, percentiles & live SVG sparklines
    └── ExportModal.tsx  # Mermaid copy & JSON export/import modal
```

---

## Local Development

```bash
git clone https://github.com/Elieseee/pulsegrid.git
cd pulsegrid
npm install
npm run dev
```

Run checks locally:

```bash
npm run typecheck
npm test
npm run build
```

## License

Released under the [MIT License](LICENSE).

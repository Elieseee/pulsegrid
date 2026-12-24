import type { GlobalMetrics, TelemetryPoint } from "../engine/types";

interface TelemetryDockProps {
  metrics: GlobalMetrics;
  history: readonly TelemetryPoint[];
}

interface SparklineProps {
  label: string;
  value: string;
  data: readonly number[];
  color: string;
  minMaxHint?: string;
}

function SparklineCard({ label, value, data, color }: SparklineProps) {
  const width = 220;
  const height = 50;
  const max = Math.max(1, ...data);
  const points =
    data.length > 1
      ? data.map((v, i) => {
          const x = (i / (data.length - 1)) * width;
          const y = height - 4 - (Math.max(0, v) / max) * (height - 10);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
      : [`0,${height - 4}`, `${width},${height - 4}`];

  const linePath = `M ${points.join(" L ")}`;
  const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;
  const gradId = `grad-${label.replace(/[^a-z0-9]/gi, "").toLowerCase()}`;

  return (
    <div className="spark-card">
      <div className="spark-head">
        <span>{label}</span>
        <span className="spark-val" style={{ color }}>
          {value}
        </span>
      </div>
      <svg
        className="spark-svg"
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.32" />
            <stop offset="100%" stopColor={color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill={`url(#${gradId})`} />
        <path
          d={linePath}
          fill="none"
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export function TelemetryDock({ metrics, history }: TelemetryDockProps) {
  const slaClass = metrics.slaStatus.toLowerCase();
  const rpsSeries = history.map((p) => p.rps);
  const latSeries = history.map((p) => p.p95LatencyMs);
  const errSeries = history.map((p) => p.errorPercent);

  return (
    <footer className="telemetry-dock">
      <div className="kpi-strip">
        <div className="kpi-cell">
          <span className="kpi-label">SLA Health</span>
          <span className="kpi-value">
            <span className={`status-pill ${slaClass}`}>{metrics.slaStatus}</span>
          </span>
        </div>
        <div className="kpi-cell">
          <span className="kpi-label">Success Rate</span>
          <span
            className="kpi-value"
            style={{
              color:
                metrics.successRate >= 99
                  ? "#34d399"
                  : metrics.successRate >= 95
                    ? "#f59e0b"
                    : "#f43f5e",
            }}
          >
            {metrics.successRate.toFixed(1)}%
          </span>
        </div>
        <div className="kpi-cell">
          <span className="kpi-label">Latency p50 / p95 / p99</span>
          <span className="kpi-value" style={{ fontSize: 12.5 }}>
            {metrics.p50LatencyMs} / {metrics.p95LatencyMs} / {metrics.p99LatencyMs} ms
          </span>
        </div>
        <div className="kpi-cell">
          <span className="kpi-label">Active Packets</span>
          <span className="kpi-value" style={{ color: "#22d3ee" }}>
            {metrics.activePackets}
          </span>
        </div>
      </div>

      <div className="sparklines">
        <SparklineCard
          label="Throughput"
          value={`${metrics.totalRps} rps`}
          data={rpsSeries}
          color="#22d3ee"
        />
        <SparklineCard
          label="p95 Latency"
          value={`${metrics.p95LatencyMs} ms`}
          data={latSeries}
          color={metrics.p95LatencyMs > 400 ? "#f43f5e" : metrics.p95LatencyMs > 180 ? "#f59e0b" : "#34d399"}
        />
        <SparklineCard
          label="Error Rate"
          value={`${metrics.errorRate.toFixed(1)}%`}
          data={errSeries}
          color={metrics.errorRate > 5 ? "#f43f5e" : metrics.errorRate > 1 ? "#f59e0b" : "#94a3b8"}
        />
      </div>
    </footer>
  );
}

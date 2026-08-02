export function ProgressBar({ value }: { value: number }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <div className="progress-track" style={{ flex: 1 }}>
        <div className="progress-fill" style={{ width: `${value}%` }} />
      </div>
      <span className="muted" style={{ width: 36, textAlign: "right" }}>
        {value}%
      </span>
    </div>
  );
}

import Link from "next/link";
import type { RoadmapSummary } from "@skillforge/shared";
import { ProgressBar } from "./ProgressBar";

export function RoadmapCard({
  roadmap,
  onDelete,
}: {
  roadmap: RoadmapSummary;
  onDelete: (id: string) => void;
}) {
  return (
    <div className="card" style={{ position: "relative" }}>
      <Link href={`/roadmaps/${roadmap.id}`} style={{ textDecoration: "none", color: "inherit" }}>
        <h3 style={{ margin: "0 0 6px", paddingRight: 70 }}>{roadmap.title}</h3>
        {roadmap.description && (
          <p className="muted" style={{ margin: "0 0 12px" }}>
            {roadmap.description}
          </p>
        )}
        <ProgressBar value={roadmap.progress} />
      </Link>
      <button
        className="btn-ghost"
        style={{ position: "absolute", top: 14, right: 14, padding: "4px 10px" }}
        onClick={(e) => {
          e.preventDefault();
          if (confirm(`Удалить дорожную карту «${roadmap.title}»?`)) {
            onDelete(roadmap.id);
          }
        }}
      >
        Удалить
      </button>
    </div>
  );
}

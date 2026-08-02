"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import type { Roadmap } from "@skillforge/shared";
import { ProgressBar } from "@/components/ProgressBar";
import { apiGet, ApiError } from "@/lib/api";

export default function PublicRoadmapPage() {
  const { id } = useParams<{ id: string }>();
  const [roadmap, setRoadmap] = useState<Roadmap | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    apiGet<Roadmap>(`/public/roadmaps/${id}`)
      .then(setRoadmap)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setNotFound(true);
      });
  }, [id]);

  if (notFound) {
    return (
      <div className="container">
        <p className="muted">
          Эта дорожная карта не найдена или больше не публичная.
        </p>
      </div>
    );
  }

  if (!roadmap) {
    return (
      <div className="container">
        <p className="muted">Загрузка…</p>
      </div>
    );
  }

  return (
    <div className="container">
      <p className="muted" style={{ marginBottom: 4 }}>
        Публичная дорожная карта — только для чтения
      </p>
      <h1 style={{ fontSize: 24, marginBottom: 4 }}>{roadmap.title}</h1>
      {roadmap.description && <p className="muted">{roadmap.description}</p>}
      <div style={{ margin: "16px 0 24px" }}>
        <ProgressBar value={roadmap.progress} />
      </div>

      <div className="card">
        {roadmap.milestones.length === 0 && <p className="muted">Этапов пока нет.</p>}
        {roadmap.milestones.map((m) => {
          const done = m.status === "done";
          return (
            <div className="milestone" key={m.id}>
              <div
                className={`milestone-check${done ? " done" : ""}`}
                style={{ pointerEvents: "none" }}
              >
                {done ? "✓" : ""}
              </div>
              <div>
                <div style={{ textDecoration: done ? "line-through" : "none" }}>{m.title}</div>
                {m.description && <div className="muted">{m.description}</div>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

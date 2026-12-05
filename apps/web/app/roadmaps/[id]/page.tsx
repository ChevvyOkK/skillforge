"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import type { Milestone, Roadmap } from "@skillforge/shared";
import { useAuth } from "@/lib/auth-context";
import { AuthGuard } from "@/components/AuthGuard";
import { ProgressBar } from "@/components/ProgressBar";
import { ApiError } from "@/lib/api";

const milestoneErrors: Record<string, string> = {
  "A milestone cannot depend on itself": "Этап не может зависеть от самого себя.",
  "dependsOn must reference existing milestones in the same roadmap":
    "Выберите существующие этапы из этой дорожной карты.",
  "This dependency would create a cycle in the roadmap":
    "Эта зависимость создаст цикл. Измените список зависимостей.",
  "Reopen the milestone before adding unfinished dependencies":
    "Верните этап в работу, прежде чем добавлять незавершённые зависимости.",
  "Cannot complete a milestone before its dependencies are done":
    "Сначала завершите этапы, от которых зависит этот этап.",
  "Reopen completed dependent milestones first":
    "Сначала верните в работу выполненные этапы, которые зависят от этого этапа.",
};

function milestoneErrorMessage(error: unknown, fallback: string) {
  return error instanceof ApiError ? milestoneErrors[error.message] ?? fallback : fallback;
}

function MilestoneRow({
  milestone,
  allMilestones,
  editing,
  onToggle,
  onStartEdit,
  onCancelEdit,
  onSave,
  onDelete,
  error,
}: {
  milestone: Milestone;
  allMilestones: Milestone[];
  editing: boolean;
  onToggle: (m: Milestone) => void;
  onStartEdit: (id: string) => void;
  onCancelEdit: () => void;
  onSave: (id: string, title: string, description: string, dependsOn: string[]) => Promise<boolean>;
  onDelete: (id: string) => void;
  error: string | null;
}) {
  const done = milestone.status === "done";
  const disabled = !done && !milestone.unlocked;
  const [title, setTitle] = useState(milestone.title);
  const [description, setDescription] = useState(milestone.description ?? "");
  const [dependsOn, setDependsOn] = useState<string[]>(milestone.dependsOn);
  const [saving, setSaving] = useState(false);

  if (editing) {
    const candidates = allMilestones.filter((m) => m.id !== milestone.id);
    return (
      <div role="group" aria-label={milestone.title} className="milestone" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
        <input aria-label="Заголовок этапа" value={title} onChange={(e) => setTitle(e.target.value)} />
        <textarea aria-label="Описание этапа" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
        {candidates.length > 0 && (
          <div>
            <div className="muted" style={{ marginBottom: 4 }}>
              Зависит от
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              {candidates.map((m) => (
                <label
                  key={m.id}
                  className="muted"
                  style={{ display: "flex", alignItems: "center", gap: 8 }}
                >
                  <input
                    type="checkbox"
                    checked={dependsOn.includes(m.id)}
                    onChange={() =>
                      setDependsOn((prev) =>
                        prev.includes(m.id) ? prev.filter((x) => x !== m.id) : [...prev, m.id],
                      )
                    }
                  />
                  {m.title}
                </label>
              ))}
            </div>
          </div>
        )}
        {error && <p role="alert" className="error">{error}</p>}
        <div style={{ display: "flex", gap: 8 }}>
          <button
            className="btn"
            disabled={saving || !title.trim()}
            onClick={async () => {
              setSaving(true);
              const ok = await onSave(milestone.id, title.trim(), description, dependsOn);
              setSaving(false);
              if (ok) onCancelEdit();
            }}
          >
            {saving ? "Сохраняем…" : "Сохранить"}
          </button>
          <button className="btn-ghost" onClick={onCancelEdit} disabled={saving}>
            Отмена
          </button>
        </div>
      </div>
    );
  }

  return (
    <div role="group" aria-label={milestone.title} className="milestone">
      <button
        className={`milestone-check${done ? " done" : ""}`}
        aria-label={`${done ? "Вернуть в работу" : "Завершить"}: ${milestone.title}`}
        disabled={disabled}
        title={disabled ? "Сначала выполните зависимости" : undefined}
        onClick={() => onToggle(milestone)}
      >
        {done ? "✓" : ""}
      </button>
      <div style={{ flex: 1 }}>
        <div style={{ textDecoration: done ? "line-through" : "none" }}>{milestone.title}</div>
        {milestone.description && <div className="muted">{milestone.description}</div>}
        {!done && !milestone.unlocked && (
          <div className="muted">Заблокировано зависимостями</div>
        )}
      </div>
      <div style={{ display: "flex", gap: 6 }}>
        <button className="btn-ghost" style={{ padding: "4px 10px" }} onClick={() => onStartEdit(milestone.id)}>
          Изменить
        </button>
        <button
          className="btn-ghost"
          style={{ padding: "4px 10px" }}
          onClick={() => {
            if (confirm(`Удалить этап «${milestone.title}»?`)) onDelete(milestone.id);
          }}
        >
          Удалить
        </button>
      </div>
    </div>
  );
}

function RoadmapDetail({ id }: { id: string }) {
  const router = useRouter();
  const { api } = useAuth();
  const [roadmap, setRoadmap] = useState<Roadmap | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dependsOn, setDependsOn] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const [editingRoadmap, setEditingRoadmap] = useState(false);
  const [roadmapTitle, setRoadmapTitle] = useState("");
  const [roadmapDescription, setRoadmapDescription] = useState("");
  const [editingMilestoneId, setEditingMilestoneId] = useState<string | null>(null);
  const [milestoneError, setMilestoneError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api.get<Roadmap>(`/roadmaps/${id}`).then((data) => {
      if (active) setRoadmap(data);
    }).catch((err) => {
      if (!active) return;
      const message = err instanceof ApiError
        ? ({ 401: "Сессия истекла. Войдите снова.", 403: "У вас нет доступа к этой карте.", 404: "Дорожная карта не найдена." } as Record<number, string>)[err.status]
        : undefined;
      setLoadError(message ?? "Не удалось загрузить дорожную карту.");
    });
    return () => { active = false; };
  }, [api, id, retry]);

  async function onToggle(milestone: Milestone) {
    setError(null);
    const nextStatus = milestone.status === "done" ? "pending" : "done";
    try {
      const updated = await api.patch<Roadmap>(
        `/roadmaps/${id}/milestones/${milestone.id}/status`,
        { status: nextStatus },
      );
      setRoadmap(updated);
    } catch (err) {
      setError(milestoneErrorMessage(err, "Не удалось обновить этап."));
    }
  }

  async function onAddMilestone(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      await api.post(`/roadmaps/${id}/milestones`, {
        title,
        description: description || undefined,
        dependsOn,
      });
      setTitle("");
      setDescription("");
      setDependsOn([]);
      try {
        setRoadmap(await api.get<Roadmap>(`/roadmaps/${id}`));
      } catch {
        setLoadError("Этап добавлен. Не удалось обновить дорожную карту.");
      }
    } catch (err) {
      setError(milestoneErrorMessage(err, "Не удалось добавить этап."));
    } finally {
      setPending(false);
    }
  }

  async function onSaveMilestone(
    milestoneId: string,
    newTitle: string,
    newDescription: string,
    newDependsOn: string[],
  ): Promise<boolean> {
    setMilestoneError(null);
    try {
      const updated = await api.patch<Roadmap>(`/roadmaps/${id}/milestones/${milestoneId}`, {
        title: newTitle,
        description: newDescription || null,
        dependsOn: newDependsOn,
      });
      setRoadmap(updated);
      return true;
    } catch (err) {
      setMilestoneError(milestoneErrorMessage(err, "Не удалось изменить этап."));
      return false;
    }
  }

  async function onDeleteMilestone(milestoneId: string) {
    setError(null);
    try {
      const updated = await api.del<Roadmap>(`/roadmaps/${id}/milestones/${milestoneId}`);
      setRoadmap(updated);
      setDependsOn((selected) => selected.filter((item) => item !== milestoneId));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось удалить этап");
    }
  }

  async function onSaveRoadmap() {
    if (!roadmapTitle.trim()) return;
    setError(null);
    try {
      const updated = await api.patch<Roadmap>(`/roadmaps/${id}`, {
        title: roadmapTitle.trim(),
        description: roadmapDescription || null,
      });
      setRoadmap(updated);
      setEditingRoadmap(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось изменить дорожную карту");
    }
  }

  async function onDeleteRoadmap() {
    if (!roadmap || !confirm(`Удалить дорожную карту «${roadmap.title}»?`)) return;
    try {
      await api.del(`/roadmaps/${id}`);
      router.push("/roadmaps");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось удалить дорожную карту");
    }
  }

  async function onToggleVisibility() {
    setError(null);
    if (!roadmap) return;
    try {
      const updated = await api.patch<Roadmap>(`/roadmaps/${id}/visibility`, {
        isPublic: !roadmap.isPublic,
      });
      setRoadmap(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось изменить видимость");
    }
  }

  function toggleDependency(milestoneId: string) {
    setDependsOn((prev) =>
      prev.includes(milestoneId) ? prev.filter((x) => x !== milestoneId) : [...prev, milestoneId],
    );
  }

  if (loadError) {
    return (
      <div className="container">
        <p role="alert" className="error">{loadError}</p>
        <button className="btn-ghost" onClick={() => { setLoadError(null); setRetry(retry + 1); }}>
          Повторить
        </button>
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
      {editingRoadmap ? (
        <div className="card">
          <div className="field">
            <label htmlFor="r-title">Заголовок</label>
            <input id="r-title" value={roadmapTitle} onChange={(e) => setRoadmapTitle(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="r-description">Описание</label>
            <textarea
              id="r-description"
              rows={2}
              value={roadmapDescription}
              onChange={(e) => setRoadmapDescription(e.target.value)}
            />
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn" disabled={!roadmapTitle.trim()} onClick={onSaveRoadmap}>
              Сохранить
            </button>
            <button className="btn-ghost" onClick={() => setEditingRoadmap(false)}>
              Отмена
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
          <div>
            <h1 style={{ fontSize: 24, marginBottom: 4 }}>{roadmap.title}</h1>
            {roadmap.description && <p className="muted">{roadmap.description}</p>}
            {roadmap.isPublic && (
              <p className="muted" style={{ marginTop: 6 }}>
                Публичная ссылка:{" "}
                <a href={`/public/roadmaps/${roadmap.id}`} target="_blank" rel="noreferrer">
                  /public/roadmaps/{roadmap.id}
                </a>
              </p>
            )}
          </div>
          <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
            <button className="btn-ghost" onClick={onToggleVisibility}>
              {roadmap.isPublic ? "Сделать приватной" : "Сделать публичной"}
            </button>
            <button
              className="btn-ghost"
              onClick={() => {
                setRoadmapTitle(roadmap.title);
                setRoadmapDescription(roadmap.description ?? "");
                setEditingRoadmap(true);
              }}
            >
              Изменить
            </button>
            <button className="btn-ghost" onClick={onDeleteRoadmap}>
              Удалить
            </button>
          </div>
        </div>
      )}

      {error && <p role="alert" className="error">{error}</p>}
      <div style={{ margin: "16px 0 24px" }}>
        <ProgressBar value={roadmap.progress} />
      </div>

      <div className="card">
        {roadmap.milestones.length === 0 && (
          <p className="muted">Этапов пока нет — добавьте первый ниже.</p>
        )}
        {roadmap.milestones.map((m) => (
          <MilestoneRow
            key={`${m.id}-${editingMilestoneId === m.id}`}
            milestone={m}
            allMilestones={roadmap.milestones}
            editing={editingMilestoneId === m.id}
            onToggle={onToggle}
            onStartEdit={(mid) => {
              setMilestoneError(null);
              setEditingMilestoneId(mid);
            }}
            onCancelEdit={() => setEditingMilestoneId(null)}
            onSave={onSaveMilestone}
            onDelete={onDeleteMilestone}
            error={editingMilestoneId === m.id ? milestoneError : null}
          />
        ))}
      </div>

      <form onSubmit={onAddMilestone} className="card">
        <div className="field">
          <label htmlFor="m-title">Новый этап</label>
          <input
            id="m-title"
            minLength={3}
            maxLength={160}
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="m-description">Описание (необязательно)</label>
          <textarea
            id="m-description"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        {roadmap.milestones.length > 0 && (
          <div className="field">
            <label>Зависит от</label>
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {roadmap.milestones.map((m) => (
                <label
                  key={m.id}
                  className="muted"
                  style={{ display: "flex", alignItems: "center", gap: 8 }}
                >
                  <input
                    type="checkbox"
                    checked={dependsOn.includes(m.id)}
                    onChange={() => toggleDependency(m.id)}
                  />
                  {m.title}
                </label>
              ))}
            </div>
          </div>
        )}
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "Добавляем…" : "Добавить этап"}
        </button>
      </form>
    </div>
  );
}

export default function RoadmapDetailPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <AuthGuard>
      <RoadmapDetail key={id} id={id} />
    </AuthGuard>
  );
}

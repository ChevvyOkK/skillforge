"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { Roadmap } from "@skillforge/shared";
import { useAuth } from "@/lib/auth-context";
import { AuthGuard } from "@/components/AuthGuard";
import { RoadmapCard } from "@/components/RoadmapCard";
import { ApiError } from "@/lib/api";

function RoadmapsList() {
  const { api } = useAuth();
  const router = useRouter();
  const [roadmaps, setRoadmaps] = useState<Roadmap[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    let active = true;
    api.get<Roadmap[]>("/roadmaps").then((data) => {
      if (active) setRoadmaps(data);
    }).catch(() => {
      if (active) setLoadError(true);
    });
    return () => { active = false; };
  }, [api, attempt]);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const roadmap = await api.post<Roadmap>("/roadmaps", {
        title,
        description: description || undefined,
      });
      router.push(`/roadmaps/${roadmap.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось создать дорожную карту");
    } finally {
      setPending(false);
    }
  }

  async function onDelete(id: string) {
    try {
      await api.del(`/roadmaps/${id}`);
      setRoadmaps((prev) => prev?.filter((r) => r.id !== id) ?? prev);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Не удалось удалить дорожную карту");
    }
  }

  return (
    <div className="container">
      <h1 style={{ fontSize: 24, marginBottom: 20 }}>Мои дорожные карты</h1>

      <form onSubmit={onCreate} className="card">
        <div className="field">
          <label htmlFor="title">Новая дорожная карта</label>
          <input
            id="title"
            placeholder="Например, «Выучить Rust»"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="description">Описание (необязательно)</label>
          <textarea
            id="description"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        {error && <p className="error">{error}</p>}
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "Создаём…" : "Создать"}
        </button>
      </form>

      {loadError && (
        <>
          <p role="alert" className="error">Не удалось загрузить дорожные карты.</p>
          <button className="btn-ghost" onClick={() => { setLoadError(false); setAttempt(attempt + 1); }}>
            Повторить
          </button>
        </>
      )}
      {!loadError && roadmaps === null && <p className="muted">Загрузка…</p>}
      {roadmaps?.length === 0 && (
        <p className="muted">Пока нет ни одной дорожной карты — создайте первую выше.</p>
      )}
      {roadmaps?.map((r) => <RoadmapCard key={r.id} roadmap={r} onDelete={onDelete} />)}
    </div>
  );
}

export default function RoadmapsPage() {
  return (
    <AuthGuard>
      <RoadmapsList />
    </AuthGuard>
  );
}

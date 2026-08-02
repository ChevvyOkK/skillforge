"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";

export default function HomePage() {
  const { status } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === "authenticated") router.replace("/roadmaps");
  }, [status, router]);

  return (
    <div className="container">
      <h1 style={{ fontSize: 32, marginBottom: 8 }}>Дорожные карты обучения</h1>
      <p className="muted" style={{ marginBottom: 24 }}>
        Разбейте большую учебную цель на этапы с зависимостями и следите за прогрессом
        автоматически.
      </p>
      {status === "unauthenticated" && (
        <Link href="/register" className="btn">
          Начать
        </Link>
      )}
    </div>
  );
}

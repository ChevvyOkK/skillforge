"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";

export function TopBar() {
  const { status, user, logout } = useAuth();
  const router = useRouter();

  return (
    <div className="top-bar">
      <Link href="/" className="brand">
        SkillForge
      </Link>
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        {status === "authenticated" && user ? (
          <>
            <span className="muted">{user.name}</span>
            <button
              className="btn-ghost"
              onClick={async () => {
                await logout();
                router.push("/login");
              }}
            >
              Выйти
            </button>
          </>
        ) : status === "unauthenticated" ? (
          <>
            <Link href="/login" className="btn-ghost">
              Войти
            </Link>
            <Link href="/register" className="btn">
              Регистрация
            </Link>
          </>
        ) : null}
      </div>
    </div>
  );
}

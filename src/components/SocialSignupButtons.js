"use client";
// 카카오·구글 원탭 가입 버튼 — SignupGate 의 social 흐름을 잠금 카드 없이 랜딩에서 쓰는 작은 버전.
// 인증 후 /auth/callback 이 ownly_next 를 읽어 next 경로로 보낸다.
import { useState } from "react";
import Link from "next/link";
import { supabase } from "../lib/supabase";
import { trackToolCta } from "../lib/track";

/**
 * @param tool 계측 키 (tool_view 와 같은 값)
 * @param next 가입 후 이동할 경로
 */
export default function SocialSignupButtons({ tool, next = "/dashboard" }) {
  const [busy, setBusy] = useState(null);
  const href = `/login?mode=signup&next=${encodeURIComponent(next)}`;

  const social = async (provider) => {
    setBusy(provider);
    trackToolCta(tool);
    try { localStorage.setItem("ownly_next", next); } catch {}
    try {
      const { data, error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: `${window.location.origin}/auth/callback` } });
      if (error) throw error;
      if (data?.url) window.location.href = data.url;
    } catch {
      // 인앱 브라우저 등에서 실패하면 기존 가입 페이지로 보낸다
      window.location.href = href;
    }
  };

  const btn = { display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "1 1 200px", minHeight: 48, padding: "12px 18px", borderRadius: "var(--radius-md)", fontSize: 14, fontWeight: 800, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap", transition: "opacity var(--t-fast) var(--ease)" };

  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <button type="button" onClick={() => social("kakao")} disabled={!!busy} style={{ ...btn, background: "#FEE500", color: "#191600", border: "1px solid #FEE500", opacity: busy && busy !== "kakao" ? 0.6 : 1 }}>
          {busy === "kakao" ? "카카오로 이동 중..." : "카카오로 3초 가입"}
        </button>
        <button type="button" onClick={() => social("google")} disabled={!!busy} style={{ ...btn, background: "#fff", color: "#1a2744", border: "1px solid var(--border)", opacity: busy && busy !== "google" ? 0.6 : 1 }}>
          {busy === "google" ? "Google로 이동 중..." : "Google로 가입"}
        </button>
      </div>
      <p style={{ fontSize: 12, color: "var(--text-faint)", margin: "10px 0 0", lineHeight: 1.6 }}>
        <Link href={href} onClick={() => trackToolCta(tool)} style={{ color: "var(--text-muted)", textDecoration: "underline" }}>
          이메일·네이버로 가입
        </Link>
      </p>
    </div>
  );
}

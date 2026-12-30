// 외부 의존성 헬스체크 — 매일 새벽 크론 (vercel.json) + 운영자 수동 호출
// 목적: 2026-08 Groq 모델 폐기로 AI 가 3주간 조용히 죽어 있던 사고의 재발 방지.
//       유료 혜택으로 파는 기능(AI 분석·실거래 조회)이 실제로 응답하는지 매일 확인하고, 실패하면 운영자에게 메일.
//
// GET /api/health?token=CRON_SECRET  (Vercel Cron 은 user-agent 로 허용)
// 검사 항목:
//   llm    — src/lib/llm.js 로 1문장 생성 (AI 분석·코멘트가 쓰는 동일 경로, 비용 수 원)
//   molit  — src/lib/molitFetch.js 로 국토부 API 를 직접 조회 (프록시와 같은 함수, 자체 HTTP 호출 없음) — 지난달 마포구 2회 → 강남구 → 전전달 마포구
//   db     — Supabase events 테이블 head 조회
// 응답: { ok, checks: { name: { ok, ms, detail, soft? } }, alerted, softOnly }
//
// 알림 규칙: llm·db 실패, MOLIT 의 HTTP/키/타임아웃/형식 불일치 오류는 즉시 메일.
//   MOLIT 가 정상 코드(000)로 "totalCount 0" 만 돌려주는 경우(soft)는 국토부 새벽 데이터 공백이라 메일을 보내지 않고
//   events(event='health_check') 에 시도별 증거(코드·totalCount·본문 앞부분)만 남긴다. 관리자 수동 호출 시 응답 JSON 으로 확인.

export const runtime = "nodejs";
export const maxDuration = 60;

import { createClient } from "@supabase/supabase-js";
import { callLLM, llmConfigured, llmKeys, GROQ_MODEL, CLAUDE_MODEL } from "../../../lib/llm";
import { fetchMolitPage } from "../../../lib/molitFetch";
import { sendOpsAlert } from "../../../lib/opsAlert";

const CRON_TOKEN = process.env.CRON_SECRET || process.env.CRON_TOKEN || "";

function authorized(req) {
  const auth = req.headers.get("authorization") || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  const token = bearer || req.headers.get("x-cron-token") || new URL(req.url).searchParams.get("token");
  if (CRON_TOKEN) return token === CRON_TOKEN; // 시크릿이 있으면 토큰만 인정 (Vercel Cron 은 CRON_SECRET 을 Bearer 로 자동 주입)
  return /vercel-cron/i.test(req.headers.get("user-agent") || ""); // 시크릿 미설정 배포에서만 UA 폴백
}

async function timed(fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    return { ok: true, ms: Date.now() - t0, detail };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, detail: e?.message || String(e), ...(e?.soft ? { soft: true } : {}) };
  }
}

// 직전 실행 기록 조회 / 이번 실행 기록 저장 — events 테이블 (service role, user_id null)
async function loadPrevRun(sb) {
  const { data } = await sb.from("events").select("props,created_at").eq("event", "health_check").order("created_at", { ascending: false }).limit(1);
  return data?.[0] || null;
}
async function saveRun(sb, props) {
  const { error } = await sb.from("events").insert({ user_id: null, event: "health_check", props });
  if (error) console.warn("[health] run log insert failed:", error.message);
}

export async function GET(req) {
  if (!authorized(req)) return Response.json({ error: "unauthorized" }, { status: 401 });

  const d = new Date(); d.setMonth(d.getMonth() - 1);
  const lastYm = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}`;

  const [llm, molit, db, login] = await Promise.all([
    timed(async () => {
      if (!llmConfigured()) throw new Error("AI API 키 미설정 (GROQ_API_KEY / ANTHROPIC_API_KEY)");
      const r = await callLLM({ system: "Reply with exactly one short Korean sentence.", user: "온리 헬스체크입니다. 정상이라고 한 문장으로 답하세요.", maxTokens: 60, effort: "low", temperature: 0 });
      if (!r.text) throw new Error("빈 응답");
      const k = llmKeys();
      return `${r.provider}:${r.model} · ${r.text.slice(0, 40)} · 키[anthropic=${k.anthropic ? "있음" : "없음"}, groq=${k.groq ? "있음" : "없음"}]${r.failed?.length ? ` · 폴백 전 실패: ${r.failed.join(" / ")}` : ""}`;
    }),
    timed(async () => {
      // 국토부 API 를 직접 호출 (프록시를 HTTP 로 다시 부르지 않음 — 호스트·인증·레이트리밋 변수 제거).
      // 지난달 마포구 2회 → 강남구 → 전전달 마포구 순으로 교차 확인하고, 시도마다 국토부가 실제로 돌려준 코드·건수·본문 앞부분을 남긴다.
      const d2 = new Date(); d2.setMonth(d2.getMonth() - 2);
      const prevYm = `${d2.getFullYear()}${String(d2.getMonth() + 1).padStart(2, "0")}`;
      const attempts = [[lastYm, "11440", "마포구"], [lastYm, "11440", "마포구"], [lastYm, "11680", "강남구"], [prevYm, "11440", "마포구"]];
      const notes = [];
      let hard = false;
      for (let i = 0; i < attempts.length; i++) {
        const [ym, cd, name] = attempts[i];
        const r = await fetchMolitPage({ type: "apt_rent", lawdCd: cd, dealYm: ym, numOfRows: 20, timeoutMs: 10000 });
        if (!r.molitError && r.items.length > 0) return `${r.items.length}건/총 ${r.totalCount}건 (${ym} ${name}${i > 0 ? `, ${i + 1}차 시도` : ""}, ${r.ms}ms)`;
        if (r.molitError) hard = true;
        notes.push(`${i + 1}차 ${ym} ${name}: ${r.molitError ? r.molitError : `0건 (code ${r.resultCode ?? "-"}, totalCount ${r.totalCount})`}${r.bodyHead ? ` · 본문: ${r.bodyHead.slice(0, 160)}` : ""}`);
        if (i < attempts.length - 1) await new Promise((res) => setTimeout(res, 5000));
      }
      const err = new Error((hard ? "MOLIT 오류 — " : "국토부 정상 응답이나 실거래 0건 (새벽 데이터 공백) — ") + notes.join(" / "));
      err.soft = !hard; // 전부 "정상 코드 + 0건" = 국토부 데이터 공백 → 메일 없이 기록만
      throw err;
    }),
    timed(async () => {
      const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
      const { error } = await sb.from("events").select("id", { count: "exact", head: true });
      if (error) throw new Error(error.message);
      return "ok";
    }),
    timed(async () => {
      // 소셜 로그인 완료 화면(/auth/callback)은 세션이 생기면 닉네임을 넣는다 → 닉네임 없는 소셜 가입자 = 계정만 생기고 로그인은 못 한 사람.
      // 네이버 로그인이 8개월 동안 한 명도 로그인시키지 못한 것을 아무도 몰랐다 (2026-12-30). 같은 제공자에서 7일 안에 2명 이상이고
      // 그중 1명이 최근 하루 안이면 실패로 알린다 (한 명이 창을 닫은 정도로는 알리지 않는다)
      const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
      const { data, error } = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
      if (error) throw new Error(error.message);
      const now = Date.now(), age = (u) => now - Date.parse(u.created_at);
      const stuck = {};
      for (const u of data?.users || []) {
        const provider = u.user_metadata?.provider === "naver" ? "naver" : u.app_metadata?.provider;
        if (!provider || provider === "email" || u.user_metadata?.nickname) continue;
        if (age(u) < 3600000 || age(u) > 7 * 86400000) continue; // 방금 가입한 사람은 아직 진행 중일 수 있다
        (stuck[provider] ||= []).push(age(u));
      }
      const bad = Object.entries(stuck).filter(([, a]) => a.length >= 2 && a.some((x) => x < 86400000));
      if (bad.length) throw new Error(bad.map(([p, a]) => `${p} 로그인: 최근 7일 가입자 ${a.length}명이 로그인을 끝내지 못함`).join(" / ") + " — 해당 로그인 버튼으로 직접 로그인해 확인 필요");
      return Object.keys(stuck).length ? `주의 ${Object.entries(stuck).map(([p, a]) => `${p} ${a.length}명`).join(", ")}` : "ok";
    }),
  ]);

  const checks = { llm, molit, db, login };
  const failed = Object.entries(checks).filter(([, c]) => !c.ok);

  // MOLIT soft 실패(정상 코드 + 0건)만 실패한 경우는 메일 없이 기록만 — 직전 실행은 참고용으로 함께 저장
  const sbLog = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  const prev = await loadPrevRun(sbLog).catch(() => null);
  const prevMolitFailed = prev?.props?.checks?.molit?.ok === false;
  const softOnly = failed.length === 1 && failed[0][0] === "molit" && Boolean(molit.soft);
  await saveRun(sbLog, { ok: failed.length === 0, softOnly, checks: Object.fromEntries(Object.entries(checks).map(([k, c]) => [k, { ok: c.ok, ms: c.ms, soft: !!c.soft, detail: String(c.detail).slice(0, 1200) }])) }).catch(() => {});

  let alerted = false;
  if (failed.length > 0 && !softOnly) {
    const lines = failed.map(([name, c]) => `[${name}] FAIL (${c.ms}ms): ${c.detail}${name === "molit" && prevMolitFailed ? " (직전 실행도 실패)" : ""}`);
    lines.push("", `참고: LLM 모델 = groq:${GROQ_MODEL} / claude:${CLAUDE_MODEL} (src/lib/llm.js)`);
    lines.push(`확인: https://www.ownly.kr/api/health?token=... · 문서 CLAUDE.md §4 AI`);
    console.error("[health] FAIL", lines.join(" | "));
    const r = await sendOpsAlert(`[온리 헬스체크] ${failed.map(([n]) => n).join(", ")} 실패`, lines);
    alerted = !r?.skipped;
  }

  // 1순위 AI 가 죽고 폴백으로만 도는 상태 — 기능은 살아 있으므로 실패로 치지 않되, 처음 생긴 날 한 번 알린다
  const fellBack = (c) => /폴백 전 실패/.test(String(c?.detail || ""));
  if (llm.ok && fellBack(llm) && !fellBack(prev?.props?.checks?.llm)) {
    const r = await sendOpsAlert("[온리 헬스체크] AI 1순위 키가 거절되어 예비 모델로 동작 중", [llm.detail, "", "Vercel 환경변수 ANTHROPIC_API_KEY 를 새 키로 바꾸거나 삭제해 주세요. 분석 기능은 Groq 로 계속 동작합니다."]);
    alerted = alerted || !r?.skipped;
  }

  if (softOnly) console.warn("[health] MOLIT soft fail (정상 코드·0건 — 메일 생략):", molit.detail);
  return Response.json({ ok: failed.length === 0, softOnly, checkedAt: new Date().toISOString(), checks, alerted }, { status: failed.length === 0 || softOnly ? 200 : 503 });
}

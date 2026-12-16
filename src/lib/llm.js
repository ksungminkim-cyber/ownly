// 서버 전용 LLM 호출 계층 — AI 임대료 분석(/api/ai-pricing)·인사이트 코멘트(/api/ai-comment)가 공용으로 사용
//
// 2026-08-16 Groq 가 llama-3.3-70b-versatile 을 종료하면서 프로덕션 AI 기능이 통째로 죽었던 사고의 재발 방지:
//  - 제공자 두 곳(Anthropic Claude · Groq)을 모두 지원하고, 키가 있는 쪽을 우선 사용
//  - 우선 제공자가 실패(모델 폐기·장애·한도)하면 다른 제공자로 즉시 재시도
//  - 모델 ID 는 이 파일 한 곳에서만 관리
//
// 환경변수: ANTHROPIC_API_KEY (있으면 1순위), GROQ_API_KEY (2순위 또는 폴백)

import Anthropic from "@anthropic-ai/sdk";

// 기본 claude-opus-5. 비용을 낮추려면 Vercel 환경변수 ANTHROPIC_MODEL=claude-sonnet-5 로 재배포 없이 전환 가능
export const CLAUDE_MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5";
export const GROQ_MODEL = "openai/gpt-oss-120b"; // llama-3.3-70b-versatile 공식 후속 (Groq 프로덕션 티어)
// 비전(이미지 입력) 전용 — gpt-oss 는 이미지를 받지 못함. 2026-09-28 console.groq.com/docs/vision 에서 확인한 유일한 비전 모델
// (qwen/qwen3.6-27b 가 2026-09-14 종료되며 후속으로 지정됨). 종료 공지가 나오면 이 한 줄만 바꾼다.
export const GROQ_VISION_MODEL = "qwen/qwen3.8-27b";

const ANTHROPIC_KEY = process.env.ANTHROPIC_API_KEY || "";
const GROQ_KEY = process.env.GROQ_API_KEY || "";

/** 키 설정 여부만 (값은 노출하지 않음) — 헬스체크 진단용 */
export function llmKeys() {
  return { anthropic: Boolean(ANTHROPIC_KEY), groq: Boolean(GROQ_KEY) };
}

export function llmConfigured() {
  return Boolean(ANTHROPIC_KEY || GROQ_KEY);
}

// ── 응답 텍스트에서 JSON 객체만 안전하게 추출 ─────────────────────
export function extractJson(text) {
  if (!text) throw new Error("빈 응답");
  try { return JSON.parse(text); } catch {}
  const cleaned = String(text).replace(/```(?:json)?/gi, "").trim();
  try { return JSON.parse(cleaned); } catch {}
  const s = cleaned.indexOf("{"), e = cleaned.lastIndexOf("}");
  if (s >= 0 && e > s) return JSON.parse(cleaned.slice(s, e + 1));
  throw new Error("JSON 파싱 실패");
}

// ── Anthropic ─────────────────────────────────────────────────────
async function callClaude({ system, user, maxTokens, effort, json }) {
  const client = new Anthropic({ apiKey: ANTHROPIC_KEY, timeout: 50_000, maxRetries: 1 });
  const res = await client.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: maxTokens,
    system: json ? `${system}\n\nRespond with a single valid JSON object only. No markdown, no code fences, no commentary.` : system,
    messages: [{ role: "user", content: user }],
    output_config: { effort },
  });
  if (res.stop_reason === "refusal") throw new Error("모델이 요청을 거절했습니다");
  const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  if (!text) throw new Error("빈 응답");
  return { text, provider: "anthropic", model: CLAUDE_MODEL };
}

// ── Groq (OpenAI 호환) ────────────────────────────────────────────
async function callGroq({ system, user, maxTokens, json, temperature }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45_000);
  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${GROQ_KEY}` },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        temperature,
        // gpt-oss 계열은 추론 토큰이 완료 토큰 예산에 포함되어 답이 중간에 잘릴 수 있음 → 추론 낮춤 + 여유 확보
        max_tokens: maxTokens + 1000, // 예약분도 분당 한도에 잡히므로 크게 잡으면 동시 사용자가 거절된다
        reasoning_effort: "low",
        ...(json ? { response_format: { type: "json_object" } } : {}),
      }),
    });
    const raw = await res.text();
    let data;
    try { data = JSON.parse(raw); } catch { throw new Error(`Groq 응답 파싱 실패: ${raw.slice(0, 200)}`); }
    if (!res.ok) throw new Error(data?.error?.message || `Groq HTTP ${res.status}`);
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error("빈 응답");
    return { text, provider: "groq", model: GROQ_MODEL };
  } finally { clearTimeout(timer); }
}

// 일시 오류(JSON 생성 실패·5xx)는 곧바로 다시 부르면 대개 성공한다. 분당 토큰 한도에 걸리면 안내된 시간만큼 기다린다.
// 오래 걸린 실패나 긴 대기는 라우트 제한(60초)을 넘기므로 재시도하지 않는다.
async function callGroqRetry(args) {
  const t0 = Date.now();
  try { return await callGroq(args); }
  catch (e) {
    const wait = Number(String(e?.message || "").match(/try again in ([\d.]+)s/i)?.[1]) || 1;
    if (Date.now() - t0 > 12_000 || wait > 20) throw e;
    console.warn("[llm] groq retry:", e?.message);
    await new Promise((r) => setTimeout(r, Math.ceil(wait * 1000) + 300));
    return callGroq(args);
  }
}

/**
 * LLM 호출 — 키가 있는 제공자 순으로 시도하고, 실패하면 다음 제공자로 폴백.
 * @param {object} o
 * @param {string} o.system   시스템 프롬프트
 * @param {string} o.user     사용자 프롬프트
 * @param {boolean} [o.json]  true 면 JSON 객체를 기대 (파싱은 호출자가 extractJson 으로)
 * @param {number} [o.maxTokens]
 * @param {"low"|"medium"|"high"} [o.effort]  Claude 추론 깊이
 * @param {number} [o.temperature]            Groq 온도
 * @param {boolean} [o.freeOnly]  true 면 유료 제공자(Claude)를 건너뛰고 Groq 만 — 비로그인 공개 기능의 비용 노출 차단
 * @returns {Promise<{text:string, provider:string, model:string}>}
 */
export async function callLLM({ system, user, json = false, maxTokens = 2000, effort = "low", temperature = 0.3, freeOnly = false }) {
  const chain = [];
  if (ANTHROPIC_KEY && !freeOnly) chain.push(() => callClaude({ system, user, maxTokens, effort, json }));
  if (GROQ_KEY) chain.push(() => callGroqRetry({ system, user, maxTokens, json, temperature }));
  if (chain.length === 0) throw new Error("AI API 키가 설정되지 않았습니다 (ANTHROPIC_API_KEY 또는 GROQ_API_KEY)");

  let lastErr;
  // 앞 순위 제공자가 실패하고 폴백으로 성공하면 실패 사유를 결과에 남긴다 (조용한 폴백 진단용 — 헬스체크가 표시)
  const failed = [];
  for (const attempt of chain) {
    try { return { ...(await attempt()), failed }; }
    catch (e) { lastErr = e; failed.push(String(e?.message || e).slice(0, 160)); console.error("[llm] provider failed:", e?.message); }
  }
  throw lastErr;
}

// ── 비전 (이미지 1장 + 텍스트) ─────────────────────────────────────
// 이미지는 base64 로 요청 본문에만 실어 보내며 이 계층은 어디에도 저장하지 않는다.
async function callClaudeVision({ system, prompt, imageBase64, mediaType, maxTokens, effort, json }) {
  const client = new Anthropic({ apiKey: ANTHROPIC_KEY, timeout: 50_000, maxRetries: 1 });
  const res = await client.messages.create({
    model: CLAUDE_MODEL,
    max_tokens: maxTokens,
    system: json ? `${system}\n\nRespond with a single valid JSON object only. No markdown, no code fences, no commentary.` : system,
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } },
        { type: "text", text: prompt },
      ],
    }],
    output_config: { effort },
  });
  if (res.stop_reason === "refusal") throw new Error("모델이 요청을 거절했습니다");
  const text = res.content.filter((b) => b.type === "text").map((b) => b.text).join("").trim();
  if (!text) throw new Error("빈 응답");
  return { text, provider: "anthropic", model: CLAUDE_MODEL };
}

// Groq 무료(on_demand) 티어는 비전 모델 분당 입력 토큰 한도(ITPM 7000)가 작아 사진 1장(약 2~3천 토큰)씩 연속 호출하면 즉시 거절된다.
// 거절 메시지의 "try again in Ns" 가 짧으면(≤25초) 그만큼 기다렸다 한 번만 재시도한다.
async function callGroqVision(args) {
  try { return await callGroqVisionOnce(args); }
  catch (e) {
    const wait = Number(String(e?.message || "").match(/try again in ([\d.]+)s/i)?.[1]);
    if (!/rate limit/i.test(e?.message || "") || !(wait > 0) || wait > 25) throw e;
    await new Promise((r) => setTimeout(r, Math.ceil(wait * 1000) + 500));
    return callGroqVisionOnce(args);
  }
}

async function callGroqVisionOnce({ system, prompt, imageBase64, mediaType, maxTokens, json, temperature }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45_000);
  try {
    const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${GROQ_KEY}` },
      body: JSON.stringify({
        model: GROQ_VISION_MODEL,
        messages: [
          { role: "system", content: system },
          { role: "user", content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: `data:${mediaType};base64,${imageBase64}` } },
          ] },
        ],
        temperature,
        max_tokens: maxTokens,
        reasoning_effort: "none", // 추출 작업이라 사고 토큰 불필요 (qwen3.x 는 none/default/low/medium/high 지원)
        ...(json ? { response_format: { type: "json_object" } } : {}),
      }),
    });
    const raw = await res.text();
    let data;
    try { data = JSON.parse(raw); } catch { throw new Error(`Groq 응답 파싱 실패: ${raw.slice(0, 200)}`); }
    if (!res.ok) throw new Error(data?.error?.message || `Groq HTTP ${res.status}`);
    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error("빈 응답");
    return { text, provider: "groq", model: GROQ_VISION_MODEL };
  } finally { clearTimeout(timer); }
}

/**
 * 비전 LLM 호출 — callLLM 과 같은 순서(Claude 키 있으면 1순위 → Groq 비전 모델)로 시도하고 실패 시 폴백.
 * @param {object} o
 * @param {string} o.system
 * @param {string} o.prompt        이미지와 함께 보낼 사용자 지시
 * @param {string} o.imageBase64   base64 (data: 접두어 없이)
 * @param {"image/jpeg"|"image/png"|"image/webp"} o.mediaType
 * @param {boolean} [o.json]
 * @returns {Promise<{text:string, provider:string, model:string}>}
 */
export async function callVisionLLM({ system, prompt, imageBase64, mediaType, json = false, maxTokens = 1500, effort = "low", temperature = 0 }) {
  const args = { system, prompt, imageBase64, mediaType, maxTokens, effort, json, temperature };
  const chain = [];
  if (ANTHROPIC_KEY) chain.push(() => callClaudeVision(args));
  if (GROQ_KEY) chain.push(() => callGroqVision(args));
  if (chain.length === 0) throw new Error("AI API 키가 설정되지 않았습니다 (ANTHROPIC_API_KEY 또는 GROQ_API_KEY)");

  let lastErr;
  const failed = [];
  for (const attempt of chain) {
    try { return { ...(await attempt()), failed }; }
    catch (e) { lastErr = e; failed.push(String(e?.message || e).slice(0, 160)); console.error("[llm] vision provider failed:", e?.message); }
  }
  throw lastErr;
}

"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PencilLine } from "lucide-react";
import { useApp } from "../context/AppContext";
import { toast } from "./shared";
import { rentMissing } from "../lib/unpaid";

/**
 * 월세 미입력 물건(첫 화면에서 주소만 저장 — rent 0·dep 0)마다 대시보드에 얇은 한 줄로 월세 입력을 안내한다.
 * 저장하면 rent > 0 이 되어 줄이 사라지고, 그때부터 수금 위젯·미납 판정·알림 대상이 된다.
 */
export default function RentPrompt() {
  const router = useRouter();
  const { tenants, updateTenant } = useApp();
  const [values, setValues] = useState({});
  const [savingId, setSavingId] = useState(null);

  const missing = tenants.filter(rentMissing);
  if (missing.length === 0) return null;

  const save = async (t) => {
    const rent = Number(values[t.id]);
    if (!(rent > 0)) { toast("월세를 입력해주세요", "error"); return; }
    setSavingId(t.id);
    try {
      await updateTenant(t.id, { rent });
      toast(`월세 ${rent.toLocaleString()}만원을 저장했습니다. 이제 미납·만료 알림이 시작됩니다`);
    } catch (e) {
      toast("저장 실패: " + (e?.message || "알 수 없는 오류"), "error");
      console.error("[rentPrompt]", e);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 14 }}>
      {missing.map((t) => (
        <div key={t.id} className="card-in" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 14px", background: "var(--surface)", border: "1px solid var(--border)", borderRadius: "var(--radius-md)" }}>
          <PencilLine size={16} color="var(--text-muted)" style={{ flexShrink: 0 }} />
          <div style={{ flex: "999 1 180px", minWidth: 0 }}>
            <p style={{ fontSize: 13, fontWeight: 700, color: "var(--text)", margin: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.addr}</p>
            <p style={{ fontSize: 11.5, color: "var(--text-muted)", margin: "2px 0 0" }}>
              월세를 넣으면 미납·만료 알림이 시작됩니다 ·{" "}
              <button onClick={() => router.push("/dashboard/properties")} style={{ background: "none", border: "none", padding: 0, minHeight: 0 /* 문장 안 텍스트 링크 — 모바일 버튼 최소 높이(38px)가 줄 간격을 벌리지 않게 */, color: "var(--text-muted)", fontSize: 11.5, textDecoration: "underline", cursor: "pointer" }}>
                전세·상세 입력
              </button>
            </p>
          </div>
          {/* 좁은 화면에서 아래 줄로 내려가면 입력 칸이 줄 전체를 채운다 (넓은 화면에서는 999:1 이라 거의 늘지 않음) */}
          <div style={{ display: "flex", gap: 6, flex: "1 1 170px" }}>
            <input
              value={values[t.id] || ""}
              onChange={(e) => setValues((v) => ({ ...v, [t.id]: e.target.value.replace(/[^0-9]/g, "") }))}
              onKeyDown={(e) => { if (e.key === "Enter") save(t); }}
              placeholder="월세 입력 (만원)"
              inputMode="numeric"
              aria-label={`${t.addr} 월세 (만원)`}
              className="num"
              style={{ flex: 1, minWidth: 0, width: 0, padding: "8px 10px", borderRadius: "var(--radius-sm)", border: "1px solid var(--border)", fontSize: 13, color: "var(--text)", background: "#fff", outline: "none", boxSizing: "border-box" }}
            />
            <button onClick={() => save(t)} disabled={savingId === t.id} className="btn btn-fill btn-sm" style={{ flexShrink: 0, opacity: savingId === t.id ? 0.7 : 1 }}>
              {savingId === t.id ? "저장 중..." : "저장"}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

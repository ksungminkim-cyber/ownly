// 세입자 포털 — 공개 조회 API (URL의 tenantId UUID가 토큰 역할)
export const dynamic = "force-dynamic";

import { NextResponse } from "next/server";
import { rentDue, bizLabel } from "../../../../lib/rent";
import { trackedSince } from "../../../../lib/unpaid";
import { createClient } from "@supabase/supabase-js";

export async function GET(req, { params }) {
  const { tenantId } = await params;
  if (!tenantId) return NextResponse.json({ error: "tenantId required" }, { status: 400 });

  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY
  );

  // 1) 세입자 정보 (공개 가능 필드만)
  const { data: tenant, error: tErr } = await admin
    .from("tenants")
    .select("id, user_id, name, address, p_type, sub_type, rent, deposit, maintenance, contract_end, start_date, pay_day, status, business_name, created_at, rent_set_at")
    .eq("id", tenantId)
    .single();

  if (tErr || !tenant) return NextResponse.json({ error: "not found" }, { status: 404 });

  // 1-1) 임대인 정보 — 납부확인서(월세 세액공제 증빙)에 필요한 최소 필드만
  let landlord = null;
  try {
    const { data: owner } = await admin.auth.admin.getUserById(tenant.user_id);
    const meta = owner?.user?.user_metadata || {};
    landlord = {
      name: meta.landlord_name || meta.full_name || null,
      businessNo: meta.business_no || null,
    };
  } catch { landlord = null; }

  // 2) 최근 12개월 납부 내역
  const now = new Date();
  const yearFrom = now.getFullYear() - 1;
  const { data: payments } = await admin
    .from("payments")
    .select("tenant_id, year, month, status, paid_date, amount, maintenance_paid, maintenance_paid_date")
    .eq("tenant_id", tenantId)
    .gte("year", yearFrom)
    .order("year", { ascending: false })
    .order("month", { ascending: false })
    .limit(18);

  // 3) 수리 이력 (세입자가 등록한 것 + 임대인이 처리한 것)
  const { data: repairs } = await admin
    .from("repairs")
    .select("id, date, category, memo, status, priority, source, completed_at, response_memo, cost")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(30);

  return NextResponse.json({
    tenant: {
      id: tenant.id,
      name: tenant.name,
      address: tenant.address,
      pType: tenant.p_type,
      sub: tenant.sub_type,
      rent: tenant.rent,
      deposit: tenant.deposit,
      maintenance: tenant.maintenance || 0,
      contract_end: tenant.contract_end,
      start_date: tenant.start_date,
      pay_day: tenant.pay_day || 5,
      status: tenant.status,
      biz: bizLabel(tenant), // 저장된 JSON 을 그대로 내보내면 세입자 화면에 원문이 보인다
      rentDue: rentDue(tenant),
      tracked_since: trackedSince(tenant), // 이 시각 전의 납부는 온리가 알 수 없다
    },
    landlord,
    payments: payments || [],
    repairs: repairs || [],
  });
}

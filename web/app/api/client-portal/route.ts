import { NextRequest, NextResponse } from "next/server";
import type { ClientPortalResponse, ClientWeightLog } from "@/lib/types";
import { getTodayIstanbulDateIso } from "@/lib/personalization";
import {
  PORTAL_MEAL_SELECT,
  projectPortalMeal,
  resolvePortalContextByCode,
} from "@/lib/client-portal-server";

// Next.js 16 cacheComponents modunda Route Handler'lar varsayılan olarak
// Node.js runtime'ında dinamik çalışır; ek olarak `Cache-Control: no-store` döner.
const NO_STORE_HEADERS = { "Cache-Control": "no-store" };

/**
 * GET /api/client-portal?code=BIRICIK-VIP
 *
 * Klinik davet kodunu sunucu tarafında doğrular; yalnızca eşleşen kliniğin
 * white-label marka bilgilerini, aktif danışan hedeflerini/kişiselleştirmesini,
 * öğünlerini, kilo geçmişini ve bugünkü su tüketimini döndürür.
 * `email` ve `ai_calibration_logs` kesinlikle döndürülmez; `anon` RLS gevşetilmez.
 */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const clientId = request.nextUrl.searchParams.get("clientId");
  const context = await resolvePortalContextByCode(code, { clientId });

  if (!context.ok) {
    return NextResponse.json(
      { error: context.error },
      { status: context.status, headers: NO_STORE_HEADERS }
    );
  }

  const { supabase, clinic, client, clients } = context;
  const todayDate = getTodayIstanbulDateIso();

  const [mealsRes, weightRes, waterRes] = await Promise.all([
    supabase
      .from("meals")
      .select(PORTAL_MEAL_SELECT)
      .eq("client_id", client.id)
      .order("created_at", { ascending: false })
      .limit(120),
    supabase
      .from("client_weight_logs")
      .select("id, clinic_id, client_id, weight_kg, note, logged_at")
      .eq("client_id", client.id)
      .eq("clinic_id", clinic.id)
      .order("logged_at", { ascending: true })
      .limit(90),
    supabase
      .from("client_water_logs")
      .select("amount_ml")
      .eq("client_id", client.id)
      .eq("clinic_id", clinic.id)
      .eq("log_date", todayDate)
      .maybeSingle(),
  ]);

  if (mealsRes.error) {
    return NextResponse.json(
      { error: "Öğün geçmişi yüklenirken bir hata oluştu." },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const meals = Array.isArray(mealsRes.data)
    ? mealsRes.data.map((row) =>
        projectPortalMeal(row as unknown as Record<string, unknown>)
      )
    : [];

  const weightLogs: ClientWeightLog[] = Array.isArray(weightRes.data)
    ? (weightRes.data as ClientWeightLog[])
    : [];

  const todayWaterMl =
    waterRes.data && typeof waterRes.data.amount_ml === "number"
      ? waterRes.data.amount_ml
      : 0;

  const payload: ClientPortalResponse = {
    clinic,
    client,
    clients,
    meals,
    weight_logs: weightLogs,
    today_water_ml: todayWaterMl,
    today_date: todayDate,
    fetched_at: new Date().toISOString(),
  };

  return NextResponse.json(payload, { status: 200, headers: NO_STORE_HEADERS });
}

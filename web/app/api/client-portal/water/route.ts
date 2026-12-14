import { NextRequest, NextResponse } from "next/server";
import { getTodayIstanbulDateIso } from "@/lib/personalization";
import { resolvePortalContextByCode } from "@/lib/client-portal-server";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };
const IS_PROD = process.env.NODE_ENV === "production";

type WaterUpdateBody = {
  clinicCode?: string;
  clientId?: string;
  deltaMl?: number;
  amountMl?: number;
};

/**
 * POST /api/client-portal/water
 *
 * Danışan portalında bugünün (`Europe/Istanbul` takvim günü) `client_water_logs`
 * kaydını `+250 ml` / `-250 ml` veya mutlak değerle günceller.
 */
export async function POST(request: NextRequest) {
  let body: WaterUpdateBody;
  try {
    body = (await request.json()) as WaterUpdateBody;
  } catch {
    return NextResponse.json(
      { error: "Geçersiz JSON istek gövdesi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const hasDelta =
    typeof body.deltaMl === "number" && Number.isFinite(body.deltaMl);
  const hasAmount =
    typeof body.amountMl === "number" && Number.isFinite(body.amountMl);

  if (!hasDelta && !hasAmount) {
    return NextResponse.json(
      { error: "Geçerli bir su miktarı (deltaMl veya amountMl) gereklidir." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const context = await resolvePortalContextByCode(body.clinicCode, {
    clientId: body.clientId,
    strictClientId: Boolean(body.clientId),
  });

  if (!context.ok) {
    return NextResponse.json(
      { error: context.error },
      { status: context.status, headers: NO_STORE_HEADERS }
    );
  }

  const { supabase, clinic, client } = context;
  const logDate = getTodayIstanbulDateIso();

  const { data: existingRow, error: readErr } = await supabase
    .from("client_water_logs")
    .select("id, amount_ml")
    .eq("client_id", client.id)
    .eq("clinic_id", clinic.id)
    .eq("log_date", logDate)
    .maybeSingle();

  if (readErr) {
    return NextResponse.json(
      {
        error: "Günlük su kaydı okunamadı.",
        ...(!IS_PROD && readErr.message ? { details: readErr.message } : {}),
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  const currentAmount =
    existingRow && typeof existingRow.amount_ml === "number"
      ? existingRow.amount_ml
      : 0;

  const computed = hasDelta
    ? currentAmount + Math.round(body.deltaMl!)
    : Math.round(body.amountMl!);
  const nextAmount = Math.max(0, Math.min(12000, computed));

  if (existingRow?.id) {
    const { error: updErr } = await supabase
      .from("client_water_logs")
      .update({
        amount_ml: nextAmount,
        updated_at: new Date().toISOString(),
      })
      .eq("id", existingRow.id)
      .eq("client_id", client.id)
      .eq("clinic_id", clinic.id);

    if (updErr) {
      return NextResponse.json(
        {
          error: "Su tüketimi güncellenemedi.",
          ...(!IS_PROD && updErr.message ? { details: updErr.message } : {}),
        },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
  } else {
    const { error: insErr } = await supabase.from("client_water_logs").insert({
      clinic_id: clinic.id,
      client_id: client.id,
      log_date: logDate,
      amount_ml: nextAmount,
    });

    if (insErr) {
      return NextResponse.json(
        {
          error: "Su tüketimi kaydedilemedi.",
          ...(!IS_PROD && insErr.message ? { details: insErr.message } : {}),
        },
        { status: 500, headers: NO_STORE_HEADERS }
      );
    }
  }

  return NextResponse.json(
    { log_date: logDate, amount_ml: nextAmount },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

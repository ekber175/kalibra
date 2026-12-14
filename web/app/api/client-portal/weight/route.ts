import { NextRequest, NextResponse } from "next/server";
import type { ClientWeightLog } from "@/lib/types";
import { resolvePortalContextByCode } from "@/lib/client-portal-server";

const NO_STORE_HEADERS = { "Cache-Control": "no-store" };
const IS_PROD = process.env.NODE_ENV === "production";

type AddWeightBody = {
  clinicCode?: string;
  clientId?: string;
  weight_kg?: number | string;
  note?: string | null;
};

type DeleteWeightBody = {
  clinicCode?: string;
  clientId?: string;
  logId?: string;
};

/**
 * POST /api/client-portal/weight
 *
 * Danışan portalından yeni tartım ekler (`client_weight_logs`) ve `clients.weight_kg`
 * alanını güncel kiloyla senkronize eder.
 */
export async function POST(request: NextRequest) {
  let body: AddWeightBody;
  try {
    body = (await request.json()) as AddWeightBody;
  } catch {
    return NextResponse.json(
      { error: "Geçersiz JSON istek gövdesi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const parsedWeight =
    typeof body.weight_kg === "number"
      ? body.weight_kg
      : Number(String(body.weight_kg ?? "").trim().replace(",", "."));

  if (!Number.isFinite(parsedWeight) || parsedWeight < 20 || parsedWeight > 350) {
    return NextResponse.json(
      { error: "Tartım değeri 20–350 kg arasında geçerli bir sayı olmalıdır." },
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
  const roundedWeight = Math.round(parsedWeight * 10) / 10;
  const note =
    typeof body.note === "string" && body.note.trim()
      ? body.note.trim().slice(0, 120)
      : null;

  const { data: insertedRow, error: insertError } = await supabase
    .from("client_weight_logs")
    .insert({
      clinic_id: clinic.id,
      client_id: client.id,
      weight_kg: roundedWeight,
      note,
    })
    .select("id, clinic_id, client_id, weight_kg, note, logged_at")
    .single();

  if (insertError || !insertedRow) {
    return NextResponse.json(
      {
        error: "Tartım kaydı oluşturulamadı. Lütfen tekrar deneyin.",
        ...(!IS_PROD && insertError?.message
          ? { details: insertError.message }
          : {}),
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  // `clients.weight_kg` alanını güncel kiloyla senkronize et
  await supabase
    .from("clients")
    .update({ weight_kg: roundedWeight })
    .eq("id", client.id)
    .eq("clinic_id", clinic.id);

  return NextResponse.json(
    {
      log: insertedRow as ClientWeightLog,
      latest_weight_kg: roundedWeight,
    },
    { status: 201, headers: NO_STORE_HEADERS }
  );
}

/**
 * DELETE /api/client-portal/weight
 *
 * Yanlış girilen tartım kaydını yalnızca ilgili klinik + danışan kapsamında siler
 * ve kalan en güncel tartımla `clients.weight_kg` değerini senkronize eder.
 */
export async function DELETE(request: NextRequest) {
  let body: DeleteWeightBody = {};
  try {
    const text = await request.text();
    if (text.trim()) {
      body = JSON.parse(text) as DeleteWeightBody;
    }
  } catch {
    return NextResponse.json(
      { error: "Geçersiz JSON istek gövdesi." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const logId = (
    body.logId ??
    request.nextUrl.searchParams.get("logId") ??
    ""
  ).trim();
  const clinicCode =
    body.clinicCode ?? request.nextUrl.searchParams.get("clinicCode");
  const clientId =
    body.clientId ?? request.nextUrl.searchParams.get("clientId");

  if (!logId) {
    return NextResponse.json(
      { error: "Silinecek tartım kaydı kimliği (logId) zorunludur." },
      { status: 400, headers: NO_STORE_HEADERS }
    );
  }

  const context = await resolvePortalContextByCode(clinicCode, {
    clientId,
    strictClientId: Boolean(clientId),
  });

  if (!context.ok) {
    return NextResponse.json(
      { error: context.error },
      { status: context.status, headers: NO_STORE_HEADERS }
    );
  }

  const { supabase, clinic, client } = context;

  const { data: deletedRows, error: deleteError } = await supabase
    .from("client_weight_logs")
    .delete()
    .eq("id", logId)
    .eq("client_id", client.id)
    .eq("clinic_id", clinic.id)
    .select("id");

  if (deleteError) {
    return NextResponse.json(
      {
        error: "Tartım kaydı silinemedi.",
        ...(!IS_PROD && deleteError.message
          ? { details: deleteError.message }
          : {}),
      },
      { status: 500, headers: NO_STORE_HEADERS }
    );
  }

  if (!Array.isArray(deletedRows) || deletedRows.length === 0) {
    return NextResponse.json(
      { error: "Silinecek tartım kaydı bulunamadı veya bu danışana ait değil." },
      { status: 404, headers: NO_STORE_HEADERS }
    );
  }

  // Kalan son tartımla clients.weight_kg değerini senkronize et
  const { data: latestRows } = await supabase
    .from("client_weight_logs")
    .select("weight_kg")
    .eq("client_id", client.id)
    .eq("clinic_id", clinic.id)
    .order("logged_at", { ascending: false })
    .limit(1);

  const nextWeight =
    Array.isArray(latestRows) &&
    latestRows[0] &&
    typeof latestRows[0].weight_kg === "number"
      ? latestRows[0].weight_kg
      : null;

  // Kalan son tartımla (hiç kalmadıysa null olarak) clients.weight_kg değerini senkronize et
  await supabase
    .from("clients")
    .update({ weight_kg: nextWeight })
    .eq("id", client.id)
    .eq("clinic_id", clinic.id);

  return NextResponse.json(
    { deleted: true, logId, latest_weight_kg: nextWeight },
    { status: 200, headers: NO_STORE_HEADERS }
  );
}

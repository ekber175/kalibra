import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

/**
 * POST /api/demo-login
 *
 * Sunucu tarafında tanımlı demo uzman kimlik bilgileriyle gerçek bir Supabase
 * oturumu (JWT app_metadata.clinic_id + PostgreSQL RLS) açar.
 *
 * Güvenlik kuralları:
 * - DEMO_CLINICIAN_EMAIL ve DEMO_CLINICIAN_PASSWORD yalnızca sunucuda okunur.
 * - Yanıtta asla şifre veya ham kullanıcı objesi döndürülmez; yalnızca oturum
 *   token'ları ve `demo_mode: true` bayrağı döner.
 */
export async function POST() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !supabaseKey) {
    return NextResponse.json(
      {
        error:
          "Sunucu yapılandırması eksik: Supabase bağlantı değişkenleri tanımlı değil.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  const demoEmail = process.env.DEMO_CLINICIAN_EMAIL?.trim();
  const demoPassword = process.env.DEMO_CLINICIAN_PASSWORD?.trim();

  if (!demoEmail || !demoPassword) {
    return NextResponse.json(
      {
        error:
          "Demo giriş şu anda yapılandırılmamış. Sunucuda DEMO_CLINICIAN_EMAIL ve DEMO_CLINICIAN_PASSWORD ortam değişkenleri tanımlanmalıdır.",
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }

  try {
    const supabase = createClient(supabaseUrl, supabaseKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const { data, error } = await supabase.auth.signInWithPassword({
      email: demoEmail,
      password: demoPassword,
    });

    if (
      error ||
      !data.session?.access_token ||
      !data.session?.refresh_token
    ) {
      return NextResponse.json(
        {
          error:
            "Demo uzman oturumu açılamadı. Demo hesap bilgilerini veya Supabase Auth yapılandırmasını kontrol edin.",
        },
        { status: 401, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
        demo_mode: true,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } }
    );
  } catch {
    return NextResponse.json(
      {
        error:
          "Demo oturumu başlatılırken sunucu bağlantı hatası oluştu. Lütfen tekrar deneyin.",
      },
      { status: 502, headers: { "Cache-Control": "no-store" } }
    );
  }
}

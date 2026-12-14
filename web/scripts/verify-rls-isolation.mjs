#!/usr/bin/env node
/**
 * Faz 2A — Multi-Tenant RLS İzolasyon & KVKK PII-Free Telemetri Doğrulama Betiği
 *
 * Kullanım (web dizini içinden):
 *   node scripts/verify-rls-isolation.mjs
 *
 * Ekstra bağımlılık gerektirmez; Node yerleşik fs ile web/.env.local dosyasını okur
 * ve mevcut @supabase/supabase-js paketiyle canlı Supabase projesini test eder.
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_DIR = path.resolve(__dirname, "..");
const ENV_PATH = path.join(WEB_DIR, ".env.local");

const TARGET_CLINIC_ID = "a1b2c3d4-e5f6-7a8b-9c0d-1e2f3a4b5c6d"; // Biricik Beslenme Kliniği (BIRICIK-VIP)
const TABLES = ["clinics", "clients", "meals", "ai_calibration_logs"];
const FORBIDDEN_PII_COLUMNS = [
  "client_id",
  "full_name",
  "email",
  "image_url",
  "phone",
];

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`.env.local dosyası bulunamadı: ${filePath}`);
  }
  const content = fs.readFileSync(filePath, "utf8");
  const env = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex === -1) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

function isPlaceholderValue(value) {
  if (!value || !value.trim()) return true;
  const v = value.trim().toLowerCase();
  return (
    v.startsWith("your_") ||
    v.startsWith("<") ||
    v.includes("placeholder") ||
    v.includes("changeme") ||
    v.includes("replace_me") ||
    v.includes("buraya") ||
    v.includes("yapistir") ||
    v.includes("yapıştır") ||
    v.includes("giriniz") ||
    v.includes("ornek") ||
    v.includes("örnek") ||
    v === "xxx" ||
    v === "service_role_key" ||
    v === "supabase_service_role_key"
  );
}

function isPermissionDeniedError(error) {
  if (!error) return false;
  const status = Number(error.status || 0);
  const code = String(error.code || "").toUpperCase();
  const msg = String(error.message || "").toLowerCase();
  return (
    status === 401 ||
    status === 403 ||
    code === "42501" ||
    code === "PGRST301" ||
    code === "PGRST302" ||
    msg.includes("permission denied") ||
    msg.includes("row-level security") ||
    msg.includes("not allowed") ||
    msg.includes("jwt")
  );
}

function isUndefinedColumnError(error) {
  if (!error) return false;
  const code = String(error.code || "").toUpperCase();
  const msg = String(error.message || "").toLowerCase();
  return (
    code === "42703" ||
    code === "PGRST204" ||
    (msg.includes("column") && msg.includes("does not exist")) ||
    msg.includes("could not find")
  );
}

function formatError(error) {
  if (!error) return "none";
  const parts = [];
  if (error.status) parts.push(`status=${error.status}`);
  if (error.code) parts.push(`code=${error.code}`);
  if (error.message) parts.push(error.message);
  return parts.join(" | ");
}

async function runTest1AnonIsolation(supabaseUrl, anonKey) {
  console.log("\n=== TEST 1: Anon İzolasyonu ===");
  const anonClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const details = [];
  let allPassed = true;

  for (const table of TABLES) {
    const { data, error } = await anonClient.from(table).select("*").limit(5);

    if (error) {
      if (isPermissionDeniedError(error)) {
        details.push(`  [OK]   ${table}: erişim reddedildi (${formatError(error)})`);
      } else {
        allPassed = false;
        details.push(`  [FAIL] ${table}: beklenmeyen hata (${formatError(error)})`);
      }
    } else if (Array.isArray(data) && data.length === 0) {
      details.push(`  [OK]   ${table}: 0 satır döndü (RLS izole)`);
    } else {
      allPassed = false;
      const count = Array.isArray(data) ? data.length : 0;
      details.push(
        `  [FAIL] ${table}: anon ile ${count} satır okunabildi!`
      );
    }
  }

  for (const line of details) console.log(line);
  const status = allPassed ? "PASS" : "FAIL";
  console.log(`=> TEST 1 SONUÇ: ${status}`);
  return { name: "Test 1 (Anon İzolasyonu)", status };
}

async function runTest2CrossTenantIsolation(
  supabaseUrl,
  anonKey,
  serviceRoleKey
) {
  console.log("\n=== TEST 2: Cross-Tenant İzolasyonu ===");

  if (isPlaceholderValue(serviceRoleKey)) {
    console.log(
      "  [WARN] SUPABASE_SERVICE_ROLE_KEY eksik veya yer tutucu; geçici kiracı/kullanıcı oluşturulamıyor."
    );
    console.log("=> TEST 2 SONUÇ: SKIP");
    return { name: "Test 2 (Cross-Tenant İzolasyonu)", status: "SKIP" };
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const suffix = crypto.randomBytes(6).toString("hex");
  const tempEmail = `rls-verify-${suffix}@example.test`;
  const tempPassword = `RlsVerify!${suffix}9A`;
  const tempAccessCode = `RLS-TMP-${suffix.toUpperCase()}`;

  let tempClinicId = null;
  let tempUserId = null;

  try {
    // 1. Geçici 2. klinik oluştur
    const { data: tempClinic, error: clinicErr } = await adminClient
      .from("clinics")
      .insert({
        name: `RLS Temp Clinic ${suffix}`,
        access_code: tempAccessCode,
        primary_color: "#10B981",
        secondary_color: "#059669",
        max_clients: 5,
      })
      .select("id")
      .single();

    if (clinicErr || !tempClinic?.id) {
      throw new Error(
        `Geçici klinik oluşturulamadı: ${formatError(clinicErr)}`
      );
    }
    tempClinicId = tempClinic.id;
    console.log(`  [INFO] Geçici klinik oluşturuldu: ${tempClinicId}`);

    // 2. Geçici kullanıcı oluştur (app_metadata.clinic_id = tempClinicId)
    const { data: userData, error: userErr } =
      await adminClient.auth.admin.createUser({
        email: tempEmail,
        password: tempPassword,
        email_confirm: true,
        app_metadata: { clinic_id: tempClinicId },
      });

    if (userErr || !userData?.user?.id) {
      throw new Error(
        `Geçici kullanıcı oluşturulamadı: ${formatError(userErr)}`
      );
    }
    tempUserId = userData.user.id;
    console.log(`  [INFO] Geçici kullanıcı oluşturuldu: ${tempUserId}`);

    // 3. Hedef kiracı (Biricik Beslenme Kliniği) referans kayıtlarını adminClient ile oku (non-destructive update testi için)
    const { data: targetClinicRow } = await adminClient
      .from("clinics")
      .select("id, name")
      .eq("id", TARGET_CLINIC_ID)
      .maybeSingle();

    const { data: targetClients } = await adminClient
      .from("clients")
      .select("id, full_name")
      .eq("clinic_id", TARGET_CLINIC_ID)
      .limit(5);

    const targetClientIds = (targetClients || []).map((c) => c.id);
    let targetMeals = [];
    if (targetClientIds.length > 0) {
      const { data: mealRows } = await adminClient
        .from("meals")
        .select("id, client_id, meal_type")
        .in("client_id", targetClientIds)
        .limit(5);
      targetMeals = mealRows || [];
    }

    const { data: targetLogs } = await adminClient
      .from("ai_calibration_logs")
      .select("id, clinic_id")
      .eq("clinic_id", TARGET_CLINIC_ID)
      .limit(5);

    // 4. Geçici kullanıcı ile oturum aç
    const tenantClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: signInData, error: signInErr } =
      await tenantClient.auth.signInWithPassword({
        email: tempEmail,
        password: tempPassword,
      });

    if (signInErr || !signInData?.session) {
      throw new Error(
        `Geçici kullanıcı oturumu açılamadı: ${formatError(signInErr)}`
      );
    }

    let allPassed = true;
    const checkBlocked = (label, { data, error }) => {
      if (error) {
        if (isPermissionDeniedError(error)) {
          console.log(
            `  [OK]   ${label}: yetkisiz/reddedildi (${formatError(error)})`
          );
          return;
        }
        allPassed = false;
        console.log(
          `  [FAIL] ${label}: beklenmeyen hata (${formatError(error)})`
        );
        return;
      }
      const count = Array.isArray(data) ? data.length : 0;
      if (count === 0) {
        console.log(`  [OK]   ${label}: 0 satır`);
      } else {
        allPassed = false;
        console.log(
          `  [FAIL] ${label}: ${count} satıra erişildi/etkilendi!`
        );
      }
    };

    // --- SELECT TESTLERİ ---
    checkBlocked(
      "SELECT clinics (Biricik Beslenme Kliniği)",
      await tenantClient
        .from("clinics")
        .select("id, name")
        .eq("id", TARGET_CLINIC_ID)
    );

    checkBlocked(
      "SELECT clients (Biricik Beslenme Kliniği)",
      await tenantClient
        .from("clients")
        .select("id, clinic_id")
        .eq("clinic_id", TARGET_CLINIC_ID)
    );

    if (targetClientIds.length > 0) {
      checkBlocked(
        "SELECT meals (Biricik Beslenme Kliniği danışanları)",
        await tenantClient
          .from("meals")
          .select("id, client_id")
          .in("client_id", targetClientIds)
      );
    } else {
      checkBlocked(
        "SELECT meals (genel)",
        await tenantClient.from("meals").select("id, client_id").limit(5)
      );
    }

    checkBlocked(
      "SELECT ai_calibration_logs (Biricik Beslenme Kliniği)",
      await tenantClient
        .from("ai_calibration_logs")
        .select("id, clinic_id")
        .eq("clinic_id", TARGET_CLINIC_ID)
    );

    // --- UPDATE TESTLERİ (mevcut değerlerle non-destructive deneme) ---
    checkBlocked(
      "UPDATE clinics (Biricik Beslenme Kliniği)",
      await tenantClient
        .from("clinics")
        .update({ name: targetClinicRow?.name || "Biricik Beslenme Kliniği" })
        .eq("id", TARGET_CLINIC_ID)
        .select("id")
    );

    if (targetClients && targetClients.length > 0) {
      const sampleClient = targetClients[0];
      checkBlocked(
        "UPDATE clients (Biricik Beslenme Kliniği)",
        await tenantClient
          .from("clients")
          .update({ full_name: sampleClient.full_name })
          .eq("id", sampleClient.id)
          .select("id")
      );
    } else {
      checkBlocked(
        "UPDATE clients (Biricik Beslenme Kliniği)",
        await tenantClient
          .from("clients")
          .update({ full_name: "RLS Test" })
          .eq("clinic_id", TARGET_CLINIC_ID)
          .select("id")
      );
    }

    if (targetMeals.length > 0) {
      const sampleMeal = targetMeals[0];
      checkBlocked(
        "UPDATE meals (Biricik Beslenme Kliniği)",
        await tenantClient
          .from("meals")
          .update({ meal_type: sampleMeal.meal_type })
          .eq("id", sampleMeal.id)
          .select("id")
      );
    } else {
      checkBlocked(
        "UPDATE meals (Biricik Beslenme Kliniği)",
        await tenantClient
          .from("meals")
          .update({ meal_type: "öğle" })
          .eq("id", "00000000-0000-0000-0000-000000000000")
          .select("id")
      );
    }

    if (targetLogs && targetLogs.length > 0) {
      const sampleLog = targetLogs[0];
      checkBlocked(
        "UPDATE ai_calibration_logs (Biricik Beslenme Kliniği)",
        await tenantClient
          .from("ai_calibration_logs")
          .update({ clinic_id: sampleLog.clinic_id })
          .eq("id", sampleLog.id)
          .select("id")
      );
    } else {
      checkBlocked(
        "UPDATE ai_calibration_logs (Biricik Beslenme Kliniği)",
        await tenantClient
          .from("ai_calibration_logs")
          .update({ clinic_id: TARGET_CLINIC_ID })
          .eq("clinic_id", TARGET_CLINIC_ID)
          .select("id")
      );
    }

    const status = allPassed ? "PASS" : "FAIL";
    console.log(`=> TEST 2 SONUÇ: ${status}`);
    return { name: "Test 2 (Cross-Tenant İzolasyonu)", status };
  } catch (err) {
    console.log(`  [FAIL] Test 2 çalışma hatası: ${err.message}`);
    console.log("=> TEST 2 SONUÇ: FAIL");
    return { name: "Test 2 (Cross-Tenant İzolasyonu)", status: "FAIL" };
  } finally {
    if (tempUserId) {
      const { error: delUserErr } =
        await adminClient.auth.admin.deleteUser(tempUserId);
      if (delUserErr) {
        console.error(
          `  [CLEANUP WARN] Geçici kullanıcı silinemedi (${tempUserId}): ${formatError(delUserErr)}`
        );
      } else {
        console.log(`  [CLEANUP] Geçici kullanıcı silindi: ${tempUserId}`);
      }
    }
    if (tempClinicId) {
      const { error: delClinicErr } = await adminClient
        .from("clinics")
        .delete()
        .eq("id", tempClinicId);
      if (delClinicErr) {
        console.error(
          `  [CLEANUP WARN] Geçici klinik silinemedi (${tempClinicId}): ${formatError(delClinicErr)}`
        );
      } else {
        console.log(`  [CLEANUP] Geçici klinik silindi: ${tempClinicId}`);
      }
    }
  }
}

async function runTest3PiiFreeSchema(supabaseUrl, anonKey, serviceRoleKey) {
  console.log("\n=== TEST 3: PII-Free Telemetry Şema Kontrolü ===");

  const useAdmin = !isPlaceholderValue(serviceRoleKey);
  const client = createClient(
    supabaseUrl,
    useAdmin ? serviceRoleKey : anonKey,
    {
      auth: { autoRefreshToken: false, persistSession: false },
    }
  );

  // 1. Örnek satırlardan dönen anahtarları denetle
  const { data: rows, error: selectErr } = await client
    .from("ai_calibration_logs")
    .select("*")
    .limit(5);

  if (selectErr) {
    if (!useAdmin && isPermissionDeniedError(selectErr)) {
      console.log(
        "  [WARN] Service role key olmadığı için ai_calibration_logs şeması okunamadı."
      );
      console.log("=> TEST 3 SONUÇ: SKIP");
      return {
        name: "Test 3 (PII-Free Telemetry Şema Kontrolü)",
        status: "SKIP",
      };
    }
    console.log(
      `  [FAIL] ai_calibration_logs sorgulanamadı: ${formatError(selectErr)}`
    );
    console.log("=> TEST 3 SONUÇ: FAIL");
    return {
      name: "Test 3 (PII-Free Telemetry Şema Kontrolü)",
      status: "FAIL",
    };
  }

  let allPassed = true;
  const observedColumns = new Set();

  if (Array.isArray(rows) && rows.length > 0) {
    for (const row of rows) {
      for (const key of Object.keys(row || {})) {
        observedColumns.add(key);
      }
    }
    console.log(
      `  [INFO] Örnek satırlarda gözlenen sütunlar (${rows.length} satır): ${[...observedColumns].join(", ")}`
    );
    const leakedFromRows = FORBIDDEN_PII_COLUMNS.filter((col) =>
      observedColumns.has(col)
    );
    if (leakedFromRows.length > 0) {
      allPassed = false;
      console.log(
        `  [FAIL] Dönen satırlarda yasaklı PII sütunu bulundu: ${leakedFromRows.join(", ")}`
      );
    } else {
      console.log(
        "  [OK]   Dönen satır anahtarlarında yasaklı PII alanı yok."
      );
    }
  } else {
    console.log(
      "  [INFO] ai_calibration_logs tablosunda henüz satır yok; sütun varlığı doğrudan şema sorgusuyla doğrulanıyor."
    );
  }

  // 2. Yasaklı her sütunu doğrudan sorgulayarak şemada hiç bulunmadığını doğrula
  for (const col of FORBIDDEN_PII_COLUMNS) {
    const { error: colErr } = await client
      .from("ai_calibration_logs")
      .select(col)
      .limit(1);

    if (colErr && isUndefinedColumnError(colErr)) {
      console.log(`  [OK]   Yasaklı sütun '${col}' şemada yok.`);
    } else if (!colErr) {
      allPassed = false;
      console.log(
        `  [FAIL] Yasaklı sütun '${col}' ai_calibration_logs şemasında MEVCUT!`
      );
    } else {
      allPassed = false;
      console.log(
        `  [FAIL] '${col}' kontrolünde beklenmeyen hata: ${formatError(colErr)}`
      );
    }
  }

  const status = allPassed ? "PASS" : "FAIL";
  console.log(`=> TEST 3 SONUÇ: ${status}`);
  return { name: "Test 3 (PII-Free Telemetry Şema Kontrolü)", status };
}

async function main() {
  console.log("=========================================================");
  console.log("  Supabase RLS İzolasyon & KVKK PII-Free Doğrulama (2A)");
  console.log("=========================================================");

  const env = parseEnvFile(ENV_PATH);
  const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey =
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY || "";

  if (!supabaseUrl || !anonKey) {
    console.error(
      "HATA: web/.env.local içinde NEXT_PUBLIC_SUPABASE_URL ve publishable/anon anahtarı bulunamadı."
    );
    process.exit(1);
  }

  console.log(`Hedef Supabase URL : ${supabaseUrl}`);
  console.log(`Hedef Klinik ID    : ${TARGET_CLINIC_ID} (Biricik Beslenme Kliniği)`);
  console.log(
    `Service Role Key   : ${isPlaceholderValue(serviceRoleKey) ? "EKSİK / YER TUTUCU" : "TANIMLI"}`
  );

  const results = [];
  results.push(await runTest1AnonIsolation(supabaseUrl, anonKey));
  results.push(
    await runTest2CrossTenantIsolation(supabaseUrl, anonKey, serviceRoleKey)
  );
  results.push(
    await runTest3PiiFreeSchema(supabaseUrl, anonKey, serviceRoleKey)
  );

  console.log("\n=========================================================");
  console.log("  ÖZET RAPOR");
  console.log("=========================================================");
  for (const r of results) {
    console.log(`  [${r.status.padEnd(4)}] ${r.name}`);
  }
  console.log("=========================================================");

  const hasFail = results.some((r) => r.status === "FAIL");
  process.exit(hasFail ? 1 : 0);
}

main().catch((err) => {
  console.error("Beklenmeyen betik hatası:", err);
  process.exit(1);
});

"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Camera,
  Check,
  Copy,
  Droplets,
  ExternalLink,
  FileText,
  Loader2,
  LogOut,
  MessageSquareText,
  Pencil,
  Plus,
  Smartphone,
  Target,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { fetchClinicCalibrationSummary } from "@/lib/calibration";
import {
  DEFAULT_DAILY_WATER_GOAL_ML,
  getTodayIstanbulDateIso,
  isProtectedDemoClient,
  normalizeStringArray,
} from "@/lib/personalization";
import type {
  AnalyzeMealResponse,
  Client,
  ClientWeightLog,
  Clinic,
  ClinicCalibrationMetrics,
  Meal,
} from "@/lib/types";
import BrandLogo from "@/components/BrandLogo";
import CalibrationModal from "@/components/CalibrationModal";
import CalibrationSummaryBand from "@/components/CalibrationSummaryBand";
import ClientProfileModal from "@/components/ClientProfileModal";
import ClinicSummaryReportModal from "@/components/ClinicSummaryReportModal";
import DeleteClientModal from "@/components/DeleteClientModal";
import KvkkAuditModal from "@/components/KvkkAuditModal";
import MealList from "@/components/MealList";
import MealSimulatorModal from "@/components/MealSimulatorModal";
import MicronutrientRings from "@/components/MicronutrientRings";
import WeightProgressCard from "@/components/WeightProgressCard";

const HEX = /^#[0-9a-f]{6}$/i;

const SEX_LABEL: Record<string, string> = {
  female: "Kadın",
  male: "Erkek",
  other: "Belirtilmemiş",
};

const ACTIVITY_LABEL: Record<string, string> = {
  sedentary: "Sedanter",
  light: "Hafif Aktif",
  moderate: "Orta Aktif",
  active: "Aktif",
  very_active: "Çok Aktif",
};

function sortClientsByName(list: Client[]): Client[] {
  return [...list].sort((a, b) =>
    a.full_name.localeCompare(b.full_name, "tr-TR", { sensitivity: "base" })
  );
}

const INITIAL_METRICS: ClinicCalibrationMetrics = {
  avgDeltaPercent: null,
  avgSignedDeltaPercent: null,
  avgMaeKcal: null,
  calibratedCount: 0,
  pendingReviewCount: 0,
  sampleSize: 0,
};

type MealsState = {
  clientId: string | null;
  meals: Meal[];
  weightLogs: ClientWeightLog[];
  todayWaterMl: number;
  error: string | null;
};

/**
 * Danışanın öğünlerini, kilo geçmişini ve bugünkü su tüketimini state'e dokunmadan çeker.
 */
async function fetchClientActivityBundle(
  clientId: string
): Promise<{
  meals: Meal[];
  weightLogs: ClientWeightLog[];
  todayWaterMl: number;
  error: string | null;
}> {
  const todayIso = getTodayIstanbulDateIso();
  try {
    const [mealsRes, weightRes, waterRes] = await Promise.all([
      supabase
        .from("meals")
        .select("*")
        .eq("client_id", clientId)
        .order("created_at", { ascending: false })
        .limit(300),
      supabase
        .from("client_weight_logs")
        .select("id, clinic_id, client_id, weight_kg, note, logged_at")
        .eq("client_id", clientId)
        .order("logged_at", { ascending: true })
        .limit(90),
      supabase
        .from("client_water_logs")
        .select("amount_ml")
        .eq("client_id", clientId)
        .eq("log_date", todayIso)
        .maybeSingle(),
    ]);

    if (mealsRes.error) {
      return {
        meals: [],
        weightLogs: [],
        todayWaterMl: 0,
        error: `Öğünler yüklenemedi: ${mealsRes.error.message}`,
      };
    }

    return {
      meals: Array.isArray(mealsRes.data) ? (mealsRes.data as Meal[]) : [],
      weightLogs: Array.isArray(weightRes.data)
        ? (weightRes.data as ClientWeightLog[])
        : [],
      todayWaterMl:
        waterRes.data && typeof waterRes.data.amount_ml === "number"
          ? waterRes.data.amount_ml
          : 0,
      error: null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Bilinmeyen hata";
    return {
      meals: [],
      weightLogs: [],
      todayWaterMl: 0,
      error: `Öğünler yüklenemedi: ${message}`,
    };
  }
}

export default function DashboardPage() {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const [clinic, setClinic] = useState<Clinic | null>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mealsState, setMealsState] = useState<MealsState>({
    clientId: null,
    meals: [],
    weightLogs: [],
    todayWaterMl: 0,
    error: null,
  });
  const [profileModal, setProfileModal] = useState<
    { mode: "create" } | { mode: "edit"; client: Client } | null
  >(null);
  const [deletingClient, setDeletingClient] = useState<Client | null>(null);
  const [calibratingMeal, setCalibratingMeal] = useState<Meal | null>(null);
  const [simulatorOpen, setSimulatorOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [kvkkAuditOpen, setKvkkAuditOpen] = useState(false);
  const [calibrationMetrics, setCalibrationMetrics] =
    useState<ClinicCalibrationMetrics>(INITIAL_METRICS);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const accent =
    clinic && HEX.test(clinic.primary_color) ? clinic.primary_color : "#0F5132";

  const refreshCalibrationMetrics = useCallback(
    async (clinicId: string, clientIds: string[]) => {
      setMetricsLoading(true);
      try {
        const summary = await fetchClinicCalibrationSummary(
          clinicId,
          clientIds
        );
        setCalibrationMetrics(summary);
      } catch (err) {
        console.error("Kalibrasyon metrikleri yüklenemedi:", err);
      } finally {
        setMetricsLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    (async () => {
      const { data: sessionData } = await supabase.auth.getSession();
      if (!sessionData.session) {
        router.replace("/login");
        return;
      }

      let session = sessionData.session;
      let clinicId = session.user.app_metadata?.clinic_id as string | undefined;

      if (!clinicId) {
        const { data: refreshed } = await supabase.auth.refreshSession();
        if (refreshed.session) {
          session = refreshed.session;
          clinicId = session.user.app_metadata?.clinic_id as string | undefined;
        }
      }

      if (!clinicId) {
        console.error(
          "Klinik bulunamadı: JWT app_metadata.clinic_id eksik.",
          "user.app_metadata:",
          session.user.app_metadata
        );
        setError(
          "Hesabınızda clinic_id tanımlı değil (user.app_metadata.clinic_id eksik). Supabase SQL Editor'de kullanıcıya clinic_id atayıp çıkış yapıp yeniden giriş yapın."
        );
        setReady(true);
        return;
      }

      const { data: clinicRow, error: cErr } = await supabase
        .from("clinics")
        .select("*")
        .eq("id", clinicId)
        .maybeSingle();

      if (cErr) {
        console.error(
          "Supabase clinics sorgu hatası:",
          cErr.message,
          "user.app_metadata:",
          session.user.app_metadata
        );
        setError(`Klinik verisi alınamadı: ${cErr.message}`);
        setReady(true);
        return;
      }

      const c = (clinicRow ?? null) as Clinic | null;
      if (!c) {
        console.error(
          "Klinik kaydı dönmedi (RLS veya ID uyuşmazlığı).",
          "clinic_id:",
          clinicId,
          "user.app_metadata:",
          session.user.app_metadata
        );
      }
      setClinic(c);
      if (c) {
        const { data: cl } = await supabase
          .from("clients")
          .select("*")
          .eq("clinic_id", c.id)
          .order("full_name");
        const list = (cl ?? []) as Client[];
        setClients(list);
        setSelectedId(list[0]?.id ?? null);
        void refreshCalibrationMetrics(
          c.id,
          list.map((item) => item.id)
        );
      }
      setReady(true);
    })().catch((err: unknown) => {
      console.error("Panel başlatılamadı:", err);
      setError(
        "Panel verileri yüklenemedi. Bağlantınızı kontrol edip sayfayı yenileyin."
      );
      setReady(true);
    });
  }, [router, refreshCalibrationMetrics]);

  const meals: Meal[] =
    selectedId !== null && mealsState.clientId === selectedId
      ? mealsState.meals
      : [];
  const weightLogs: ClientWeightLog[] =
    selectedId !== null && mealsState.clientId === selectedId
      ? mealsState.weightLogs
      : [];
  const todayWaterMl =
    selectedId !== null && mealsState.clientId === selectedId
      ? mealsState.todayWaterMl
      : 0;
  const mealsLoading =
    selectedId !== null && mealsState.clientId !== selectedId;
  const mealsError =
    mealsState.clientId === selectedId ? mealsState.error : null;

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    void fetchClientActivityBundle(selectedId).then((result) => {
      if (!cancelled) {
        setMealsState({ clientId: selectedId, ...result });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  // İki yönlü canlı demo uyumu: Danışan portalından sekme değişimiyle dönüldüğünde
  // seçili danışanın öğünlerini, kilo/su kayıtlarını ve kalibrasyon özetini sessizce tazele.
  useEffect(() => {
    if (!clinic || !selectedId) return;
    let lastRefreshAt = 0;

    function refreshOnReturn() {
      if (document.visibilityState === "hidden") return;
      const now = Date.now();
      if (now - lastRefreshAt < 2000) return;
      lastRefreshAt = now;

      if (selectedId) {
        const refreshId = selectedId;
        void fetchClientActivityBundle(refreshId).then((result) => {
          setMealsState((prev) =>
            prev.clientId === refreshId
              ? { clientId: refreshId, ...result }
              : prev
          );
        });
      }
      if (clinic) {
        void refreshCalibrationMetrics(
          clinic.id,
          clients.map((item) => item.id)
        );
      }
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        refreshOnReturn();
      }
    }

    window.addEventListener("focus", refreshOnReturn);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("focus", refreshOnReturn);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [clinic, clients, selectedId, refreshCalibrationMetrics]);

  async function handleMealCalibrated(updatedMeal: Meal) {
    setMealsState((prev) => ({
      ...prev,
      meals: prev.meals.map((item) =>
        item.id === updatedMeal.id ? updatedMeal : item
      ),
    }));
    setCalibratingMeal(null);

    const tasks: Array<Promise<unknown>> = [];
    if (clinic) {
      tasks.push(
        refreshCalibrationMetrics(
          clinic.id,
          clients.map((item) => item.id)
        )
      );
    }
    if (selectedId) {
      const refreshId = selectedId;
      tasks.push(
        fetchClientActivityBundle(refreshId).then((result) => {
          setMealsState((prev) =>
            prev.clientId === refreshId
              ? { clientId: refreshId, ...result }
              : prev
          );
        })
      );
    }
    await Promise.all(tasks);
  }

  async function handleMealAnalyzed(response: AnalyzeMealResponse) {
    const saved = response.saved_meal;
    if (saved) {
      setMealsState((prev) => {
        if (prev.clientId !== saved.client_id) return prev;
        const withoutDuplicate = prev.meals.filter((m) => m.id !== saved.id);
        return {
          ...prev,
          meals: [saved, ...withoutDuplicate],
        };
      });
    }

    const tasks: Array<Promise<unknown>> = [];
    if (clinic) {
      tasks.push(
        refreshCalibrationMetrics(
          clinic.id,
          clients.map((item) => item.id)
        )
      );
    }
    if (selectedId) {
      const refreshId = selectedId;
      tasks.push(
        fetchClientActivityBundle(refreshId).then((result) => {
          setMealsState((prev) =>
            prev.clientId === refreshId
              ? { clientId: refreshId, ...result }
              : prev
          );
        })
      );
    }
    await Promise.all(tasks);
  }

  async function handleDeleteMeal(meal: Meal) {
    const { error: delError } = await supabase
      .from("meals")
      .delete()
      .eq("id", meal.id);

    if (delError) {
      setMealsState((prev) => ({
        ...prev,
        error: `Öğün silinemedi: ${delError.message}`,
      }));
      return;
    }

    setMealsState((prev) => ({
      ...prev,
      error: null,
      meals: prev.meals.filter((item) => item.id !== meal.id),
    }));

    if (clinic) {
      await refreshCalibrationMetrics(
        clinic.id,
        clients.map((item) => item.id)
      );
    }
  }

  function handleClientSaved(saved: Client, mode: "create" | "edit") {
    const nextClients =
      mode === "create"
        ? sortClientsByName([...clients.filter((c) => c.id !== saved.id), saved])
        : sortClientsByName(
            clients.map((c) => (c.id === saved.id ? saved : c))
          );

    setClients(nextClients);
    if (mode === "create") {
      setSelectedId(saved.id);
      setMealsState({
        clientId: null,
        meals: [],
        weightLogs: [],
        todayWaterMl: 0,
        error: null,
      });
    }
    setProfileModal(null);

    if (clinic) {
      void refreshCalibrationMetrics(
        clinic.id,
        nextClients.map((item) => item.id)
      );
    }
  }

  async function handleClientDeleted(deletedClientId: string) {
    if (isProtectedDemoClient(deletedClientId)) {
      setDeletingClient(null);
      return;
    }
    const nextClients = clients.filter((c) => c.id !== deletedClientId);
    const nextSelectedId = nextClients[0]?.id ?? null;

    setClients(nextClients);
    setSelectedId(nextSelectedId);
    if (!nextSelectedId) {
      setMealsState({
        clientId: null,
        meals: [],
        weightLogs: [],
        todayWaterMl: 0,
        error: null,
      });
    }
    setDeletingClient(null);

    if (clinic) {
      await refreshCalibrationMetrics(
        clinic.id,
        nextClients.map((item) => item.id)
      );
    }
  }

  async function handleClinicianAddWeight(input: {
    weight_kg: number;
    note: string | null;
  }): Promise<string | null> {
    if (!clinic || !selectedId) return "Aktif danışan bulunamadı.";

    const { data: inserted, error: insErr } = await supabase
      .from("client_weight_logs")
      .insert({
        clinic_id: clinic.id,
        client_id: selectedId,
        weight_kg: input.weight_kg,
        note: input.note,
      })
      .select("id, clinic_id, client_id, weight_kg, note, logged_at")
      .single();

    if (insErr || !inserted) {
      return `Tartım eklenemedi: ${insErr?.message ?? "Bilinmeyen hata"}`;
    }

    await supabase
      .from("clients")
      .update({ weight_kg: input.weight_kg })
      .eq("id", selectedId)
      .eq("clinic_id", clinic.id);

    const newLog = inserted as ClientWeightLog;
    setMealsState((prev) =>
      prev.clientId === selectedId
        ? { ...prev, weightLogs: [...prev.weightLogs, newLog] }
        : prev
    );
    setClients((prev) =>
      prev.map((c) =>
        c.id === selectedId ? { ...c, weight_kg: input.weight_kg } : c
      )
    );
    return null;
  }

  async function handleClinicianDeleteWeight(
    logId: string
  ): Promise<string | null> {
    if (!clinic || !selectedId) return "Aktif danışan bulunamadı.";

    const { error: delErr } = await supabase
      .from("client_weight_logs")
      .delete()
      .eq("id", logId)
      .eq("client_id", selectedId)
      .eq("clinic_id", clinic.id);

    if (delErr) {
      return `Tartım silinemedi: ${delErr.message}`;
    }

    const remainingLogs = weightLogs
      .filter((item) => item.id !== logId)
      .sort(
        (a, b) =>
          new Date(a.logged_at).getTime() - new Date(b.logged_at).getTime()
      );
    const latestRemaining = remainingLogs[remainingLogs.length - 1] ?? null;
    const nextWeightKg = latestRemaining ? latestRemaining.weight_kg : null;

    await supabase
      .from("clients")
      .update({ weight_kg: nextWeightKg })
      .eq("id", selectedId)
      .eq("clinic_id", clinic.id);
    setClients((prev) =>
      prev.map((c) =>
        c.id === selectedId ? { ...c, weight_kg: nextWeightKg } : c
      )
    );

    setMealsState((prev) =>
      prev.clientId === selectedId
        ? { ...prev, weightLogs: remainingLogs }
        : prev
    );
    return null;
  }

  async function logout() {
    await supabase.auth.signOut();
    router.replace("/login");
  }

  async function copyCode() {
    if (!clinic) return;
    await navigator.clipboard.writeText(clinic.access_code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F7F5F0]">
        <Loader2 className="animate-spin text-[#0F5132]" />
      </div>
    );
  }

  if (!clinic) {
    return (
      <main className="mx-auto mt-24 max-w-md rounded-3xl border border-[#E5E1D8] bg-white p-8 text-center shadow-sm">
        <h1 className="font-display mb-2 text-xl font-semibold text-[#18221D]">
          Klinik bulunamadı
        </h1>
        <p className="mb-6 text-sm text-[#5B6861]">
          {error ??
            "Hesabınız bir kliniğe bağlı değil. supabase/dietitian_setup.sql dosyasını çalıştırıp çıkış yapıp yeniden giriş yapın."}
        </p>
        <button
          onClick={logout}
          className="rounded-xl bg-[#18221D] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#27362F]"
        >
          Çıkış Yap
        </button>
      </main>
    );
  }

  const selected = clients.find((c) => c.id === selectedId) ?? null;
  const clientPortalHref = `/danisan?code=${encodeURIComponent(
    clinic.access_code
  )}${selected ? `&clientId=${encodeURIComponent(selected.id)}` : ""}`;

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#18221D]">
      <div className="clinical-app-chrome">
      <header
        className="border-b border-[#0B3B24]/25 px-6 py-5 text-white"
        style={{
          background: `linear-gradient(135deg, #0F5132 0%, ${
            HEX.test(clinic.secondary_color) ? clinic.secondary_color : "#144D36"
          } 100%)`,
        }}
      >
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            {clinic.logo_url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={clinic.logo_url}
                alt=""
                className="h-12 w-12 rounded-full border border-white/25 object-cover"
              />
            )}
            <div>
              <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
                {clinic.name}
              </h1>
              <p className="text-xs text-white/80">
                <span className="font-mono font-semibold text-white">
                  {clients.length} / {clinic.max_clients}
                </span>{" "}
                aktif danışan · Klinik Karar Destek Paneli
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={clientPortalHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-2xl border border-white/20 bg-white/15 px-3.5 py-2.5 text-xs font-semibold text-white backdrop-blur-xs transition hover:bg-white/25"
            >
              <Smartphone size={14} />
              <span>Danışan Portalı</span>
              <ExternalLink size={12} className="text-white/75" />
            </a>
            <div className="rounded-2xl border border-white/15 bg-white/12 px-4 py-2 text-sm backdrop-blur-xs">
              <div className="text-[10px] font-medium uppercase tracking-wider text-white/75">
                Danışan Giriş Kodu
              </div>
              <div className="flex items-center gap-2 font-mono text-sm font-semibold tracking-widest text-white">
                {clinic.access_code}
                <button
                  onClick={copyCode}
                  aria-label="Kodu kopyala"
                  className="rounded-md p-0.5 text-white/85 transition hover:bg-white/15 hover:text-white"
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                </button>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-2xl border border-white/15 bg-white/12 px-3.5 py-2.5 text-xs backdrop-blur-xs">
              <span
                className="h-4 w-4 rounded-full border border-white/80"
                style={{ backgroundColor: accent }}
              />
              <span className="font-mono font-medium text-white/95">
                {clinic.primary_color}
              </span>
            </div>
            <button
              onClick={logout}
              className="rounded-xl border border-white/15 bg-white/12 p-2.5 text-white/90 transition hover:bg-white/22 hover:text-white"
              aria-label="Çıkış yap"
            >
              <LogOut size={18} />
            </button>
          </div>
        </div>
      </header>

      {/* Faz 1B/2B: Klinik AI Kalibrasyon Özeti & KVKK İzolasyon Denetimi */}
      <CalibrationSummaryBand
        metrics={calibrationMetrics}
        loading={metricsLoading}
        accent={accent}
        onOpenKvkkAudit={() => setKvkkAuditOpen(true)}
      />

      <main className="mx-auto grid max-w-6xl gap-6 px-6 py-7 lg:grid-cols-[310px_1fr]">
        <aside>
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#5B6861]">
              <Users size={15} className="text-[#0F5132]" /> Danışanlar
            </h2>
            <button
              type="button"
              onClick={() => setProfileModal({ mode: "create" })}
              style={{ backgroundColor: accent }}
              className="inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:opacity-92"
            >
              <Plus size={14} />
              Yeni Danışan
            </button>
          </div>
          {clients.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#D5D0C5] bg-white p-6 text-center">
              <p className="text-sm font-medium text-[#4D5A53]">
                Henüz kayıtlı danışan yok.
              </p>
              <button
                type="button"
                onClick={() => setProfileModal({ mode: "create" })}
                style={{ backgroundColor: accent }}
                className="mt-3 inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-2xs transition hover:opacity-92"
              >
                <UserPlus size={14} />
                İlk Danışanını Ekle
              </button>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {clients.map((c) => {
                const active = c.id === selectedId;
                return (
                  <li key={c.id}>
                    <button
                      onClick={() => setSelectedId(c.id)}
                      className={`w-full rounded-2xl border p-4 text-left transition duration-150 ${
                        active
                          ? "bg-white shadow-xs"
                          : "border-[#E5E1D8] bg-white/85 hover:border-[#CBC5B8] hover:bg-white"
                      }`}
                      style={
                        active
                          ? {
                              borderColor: accent,
                              boxShadow: `0 0 0 1px ${accent}33`,
                            }
                          : undefined
                      }
                    >
                      <div className="font-semibold text-[#18221D]">
                        {c.full_name}
                      </div>
                      <div className="mt-1.5 font-mono text-[11px] text-[#5B6861]">
                        {c.target_calories ?? "—"} kcal · P{" "}
                        {c.target_protein ?? "—"} · K {c.target_carbs ?? "—"} ·
                        Y {c.target_fat ?? "—"}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>

        <section>
          {selected ? (
            <>
              <div className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#E5E1D8] bg-white p-5 shadow-2xs">
                <div>
                  <h2 className="font-display text-2xl font-semibold tracking-tight text-[#18221D]">
                    {selected.full_name}
                  </h2>
                  <p className="mt-1 font-mono text-xs text-[#5B6861]">
                    Hedef: {selected.target_calories ?? "—"} kcal · Protein{" "}
                    {selected.target_protein ?? "—"}g · Karb.{" "}
                    {selected.target_carbs ?? "—"}g · Yağ{" "}
                    {selected.target_fat ?? "—"}g
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-[#4D5A53]">
                    {selected.primary_goal && (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold text-white"
                        style={{ backgroundColor: accent }}
                      >
                        <Target size={11} />
                        {selected.primary_goal}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 font-mono font-semibold text-sky-800">
                      <Droplets size={11} className="text-sky-600" />
                      {todayWaterMl.toLocaleString("tr-TR")} /{" "}
                      {(
                        selected.daily_water_goal_ml ??
                        DEFAULT_DAILY_WATER_GOAL_ML
                      ).toLocaleString("tr-TR")}{" "}
                      ml
                    </span>
                    {selected.age != null && (
                      <span className="rounded-full border border-[#E5E1D8] bg-[#FAFAF8] px-2.5 py-0.5 font-mono">
                        {selected.age} yaş
                      </span>
                    )}
                    {selected.biological_sex &&
                      SEX_LABEL[selected.biological_sex] && (
                        <span className="rounded-full border border-[#E5E1D8] bg-[#FAFAF8] px-2.5 py-0.5">
                          {SEX_LABEL[selected.biological_sex]}
                        </span>
                      )}
                    {selected.height_cm != null && (
                      <span className="rounded-full border border-[#E5E1D8] bg-[#FAFAF8] px-2.5 py-0.5 font-mono">
                        {selected.height_cm} cm
                      </span>
                    )}
                    {selected.weight_kg != null && (
                      <span className="rounded-full border border-[#E5E1D8] bg-[#FAFAF8] px-2.5 py-0.5 font-mono">
                        {selected.weight_kg} kg
                      </span>
                    )}
                    {selected.activity_level &&
                      ACTIVITY_LABEL[selected.activity_level] && (
                        <span className="rounded-full border border-[#E5E1D8] bg-[#FAFAF8] px-2.5 py-0.5">
                          {ACTIVITY_LABEL[selected.activity_level]}
                        </span>
                      )}
                  </div>

                  {/* Alerji Rozetleri & Beslenme Tercihleri */}
                  {(normalizeStringArray(selected.allergies).length > 0 ||
                    normalizeStringArray(selected.dietary_tags).length > 0) && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {normalizeStringArray(selected.allergies).map(
                        (allergy) => (
                          <span
                            key={allergy}
                            className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-800"
                          >
                            <AlertTriangle
                              size={11}
                              className="text-rose-600"
                            />
                            Alerji: {allergy}
                          </span>
                        )
                      )}
                      {normalizeStringArray(selected.dietary_tags).map(
                        (tag) => (
                          <span
                            key={tag}
                            className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-900"
                          >
                            {tag}
                          </span>
                        )
                      )}
                    </div>
                  )}

                  {/* Haftalık Odak Notu */}
                  {selected.weekly_focus_note && (
                    <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-[#0F5132]/20 bg-[#0F5132]/[0.05] px-3 py-2 text-xs text-[#24342C]">
                      <MessageSquareText
                        size={14}
                        className="mt-0.5 shrink-0 text-[#0F5132]"
                      />
                      <span>
                        <strong className="font-semibold text-[#0F5132]">
                          Haftalık Odak:{" "}
                        </strong>
                        {selected.weekly_focus_note}
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setReportOpen(true)}
                    className="flex items-center gap-2 rounded-xl border border-[#E5E1D8] bg-[#FAFAF8] px-3.5 py-2.5 text-xs font-semibold text-[#18221D] transition hover:border-[#0F5132]/35 hover:bg-[#F7F5F0]"
                  >
                    <FileText size={14} className="text-[#0F5132]" /> Klinik
                    Raporu (PDF)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimulatorOpen(true)}
                    className="flex items-center gap-2 rounded-xl border border-[#0F5132]/25 bg-[#0F5132]/8 px-4 py-2.5 text-xs font-semibold text-[#0F5132] transition hover:border-[#0F5132]/40 hover:bg-[#0F5132]/14"
                  >
                    <Camera size={15} /> Canlı AI Öğün Testi (Simülatör)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setProfileModal({ mode: "edit", client: selected })
                    }
                    className="flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-white shadow-2xs transition hover:opacity-92"
                    style={{ backgroundColor: accent }}
                  >
                    <Pencil size={14} /> Düzenle / Kişiselleştir
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeletingClient(selected)}
                    aria-label="Danışanı sil"
                    title="Danışanı sil"
                    className="flex items-center gap-1.5 rounded-xl border border-[#E5E1D8] bg-white px-3 py-2.5 text-xs font-semibold text-[#6B7871] transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                  >
                    <Trash2 size={14} />
                    <span className="hidden sm:inline">Danışanı Sil</span>
                  </button>
                </div>
              </div>

              {mealsLoading ? (
                <Loader2 className="mx-auto mt-10 animate-spin text-slate-400" />
              ) : (
                <>
                  {mealsError && (
                    <p className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                      {mealsError}
                    </p>
                  )}

                  {/* Adım B3: Kilo & Hedef İlerleme Grafiği */}
                  <div className="mb-6">
                    <WeightProgressCard
                      weightLogs={weightLogs}
                      currentWeightKg={selected.weight_kg}
                      targetWeightKg={selected.target_weight_kg}
                      accent={accent}
                      onAddWeight={handleClinicianAddWeight}
                      onDeleteWeight={handleClinicianDeleteWeight}
                    />
                  </div>

                  {/* Faz 1B: Animasyonlu Mikro Besin Halkaları & Klinik Bilgi Kartı */}
                  <MicronutrientRings
                    client={selected}
                    meals={meals}
                    accent={accent}
                  />

                  {/* Faz 1B + B2: HITL Kalibrasyon & Silme Aksiyonlu Gün Bazlı Öğün Geçmişi */}
                  <MealList
                    meals={meals}
                    accent={accent}
                    onCalibrate={(meal) => setCalibratingMeal(meal)}
                    onDeleteMeal={handleDeleteMeal}
                  />
                </>
              )}
            </>
          ) : clients.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#D5D0C5] bg-white p-10 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F7F5F0] text-[#0F5132]">
                <UserPlus size={22} />
              </div>
              <h2 className="font-display mt-4 text-xl font-semibold text-[#18221D]">
                İlk Danışanını Ekle
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-[#5B6861]">
                Danışanın yaş, boy, kilo ve aktivite bilgilerini girerek
                Mifflin-St Jeor günlük hedeflerini ve 10 mikro besin RDA
                halkalarını otomatik oluşturun.
              </p>
              <button
                type="button"
                onClick={() => setProfileModal({ mode: "create" })}
                style={{ backgroundColor: accent }}
                className="mt-5 inline-flex items-center gap-2 rounded-2xl px-5 py-3 text-sm font-semibold text-white shadow-xs transition hover:opacity-95"
              >
                <Plus size={16} />
                İlk Danışanını Ekle
              </button>
            </div>
          ) : (
            <p className="text-slate-500">Bir danışan seçin.</p>
          )}
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl items-center justify-center gap-2 border-t border-[#E5E1D8]/80 px-6 py-5 text-[11px] text-[#6B7871]">
        <BrandLogo compact size="sm" />
        <span className="font-medium">Kalibra Klinik Altyapısı</span>
      </footer>
      </div>

      {profileModal && (
        <ClientProfileModal
          mode={profileModal.mode}
          clinicId={clinic.id}
          client={profileModal.mode === "edit" ? profileModal.client : null}
          accent={accent}
          onClose={() => setProfileModal(null)}
          onSaved={handleClientSaved}
        />
      )}

      {deletingClient && (
        <DeleteClientModal
          client={deletingClient}
          clinicId={clinic.id}
          onClose={() => setDeletingClient(null)}
          onDeleted={handleClientDeleted}
        />
      )}

      {calibratingMeal && (
        <CalibrationModal
          meal={calibratingMeal}
          accent={accent}
          onClose={() => setCalibratingMeal(null)}
          onCalibrated={handleMealCalibrated}
        />
      )}

      {simulatorOpen && selected && (
        <MealSimulatorModal
          clinic={clinic}
          client={selected}
          accent={accent}
          onClose={() => setSimulatorOpen(false)}
          onMealAnalyzed={handleMealAnalyzed}
          onOpenCalibration={(meal) => {
            setSimulatorOpen(false);
            setCalibratingMeal(meal);
          }}
        />
      )}

      {kvkkAuditOpen && (
        <KvkkAuditModal
          clinic={clinic}
          accent={accent}
          onClose={() => setKvkkAuditOpen(false)}
        />
      )}

      {reportOpen && selected && (
        <ClinicSummaryReportModal
          clinic={clinic}
          client={selected}
          meals={meals}
          weightLogs={weightLogs}
          todayWaterMl={todayWaterMl}
          calibrationMetrics={calibrationMetrics}
          accent={accent}
          onClose={() => setReportOpen(false)}
        />
      )}
    </div>
  );
}

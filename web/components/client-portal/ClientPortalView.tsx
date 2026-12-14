"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  Camera,
  KeyRound,
  Leaf,
  Loader2,
  RefreshCw,
  Sparkles,
  Stethoscope,
  Target,
  UserCheck,
} from "lucide-react";
import { getMealDayIsoKey } from "@/lib/calibration";
import { normalizeStringArray } from "@/lib/personalization";
import type {
  ClientPortalAnalyzeResponse,
  ClientPortalMeal,
  ClientPortalResponse,
  ClientWeightLog,
} from "@/lib/types";
import BrandLogo from "@/components/BrandLogo";
import MicronutrientRings from "@/components/MicronutrientRings";
import WeightProgressCard from "@/components/WeightProgressCard";
import ClientDailySummaryCard, {
  type PortalDayGroup,
} from "@/components/client-portal/ClientDailySummaryCard";
import ClientMealFeed from "@/components/client-portal/ClientMealFeed";
import ClientMealSuggestionsCard from "@/components/client-portal/ClientMealSuggestionsCard";
import ClientMealUploadModal from "@/components/client-portal/ClientMealUploadModal";
import ClientWaterCard from "@/components/client-portal/ClientWaterCard";

const HEX = /^#[0-9a-f]{6}$/i;
const DEFAULT_PORTAL_CODE = "BIRICIK-VIP";
const FOCUS_REFRESH_COOLDOWN_MS = 1800;

type PortalFetchResult =
  | { ok: true; data: ClientPortalResponse }
  | { ok: false; error: string; status: number | null };

type PortalState = {
  loadedKey: string | null;
  data: ClientPortalResponse | null;
  error: string | null;
  errorStatus: number | null;
};

async function fetchClientPortal(
  code: string,
  clientId?: string | null
): Promise<PortalFetchResult> {
  try {
    const query = new URLSearchParams({ code });
    if (clientId && clientId.trim()) {
      query.set("clientId", clientId.trim());
    }
    const res = await fetch(`/api/client-portal?${query.toString()}`, {
      cache: "no-store",
    });
    const payload = (await res.json().catch(() => ({}))) as Partial<
      ClientPortalResponse & { error?: string }
    >;

    if (!res.ok || !payload.clinic || !payload.client) {
      return {
        ok: false,
        status: res.status,
        error:
          payload.error ??
          (res.status === 404 || res.status === 400
            ? "Klinik davet kodu doğrulanamadı. Lütfen kodu kontrol edin."
            : "Portal verileri yüklenirken sunucu hatası oluştu."),
      };
    }

    return { ok: true, data: payload as ClientPortalResponse };
  } catch {
    return {
      ok: false,
      status: null,
      error:
        "Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.",
    };
  }
}

export default function ClientPortalView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const codeFromQuery = (
    searchParams.get("code") ?? DEFAULT_PORTAL_CODE
  ).trim();
  const activeCode = codeFromQuery || DEFAULT_PORTAL_CODE;
  const activeClientId = (searchParams.get("clientId") ?? "").trim();
  const portalKey = `${activeCode}|${activeClientId}`;

  const [portalState, setPortalState] = useState<PortalState>({
    loadedKey: null,
    data: null,
    error: null,
    errorStatus: null,
  });
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [codeDrawerOpen, setCodeDrawerOpen] = useState(false);
  const [codeDraftState, setCodeDraftState] = useState<{
    forCode: string;
    value: string;
  }>({
    forCode: activeCode,
    value: activeCode.toUpperCase(),
  });
  const [selectedDayIso, setSelectedDayIso] = useState<string | null>(null);

  const lastFetchRef = useRef<number>(0);

  const loading = portalState.loadedKey !== portalKey;
  const data = loading ? null : portalState.data;
  const error = loading ? null : portalState.error;
  const errorStatus = loading ? null : portalState.errorStatus;
  const codeDraft =
    codeDraftState.forCode === activeCode
      ? codeDraftState.value
      : activeCode.toUpperCase();

  function setCodeDraft(nextValue: string) {
    setCodeDraftState({
      forCode: activeCode,
      value: nextValue,
    });
  }

  // İlk yükleme, davet kodu veya danışan değişimi (senkron setState yok)
  useEffect(() => {
    let cancelled = false;

    void fetchClientPortal(activeCode, activeClientId).then((result) => {
      if (cancelled) return;
      lastFetchRef.current = Date.now();
      if (result.ok) {
        setPortalState({
          loadedKey: portalKey,
          data: result.data,
          error: null,
          errorStatus: null,
        });
      } else {
        setPortalState({
          loadedKey: portalKey,
          data: null,
          error: result.error,
          errorStatus: result.status,
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [activeCode, activeClientId, portalKey]);

  // Sekmeye geri dönüldüğünde (focus / visibilitychange) sessiz otomatik yenileme:
  // Diyetisyen panelinde yapılan kalibrasyonlar anında danışan ekranına yansır.
  useEffect(() => {
    let cancelled = false;

    function triggerSilentRefresh() {
      if (document.visibilityState === "hidden") return;
      if (Date.now() - lastFetchRef.current < FOCUS_REFRESH_COOLDOWN_MS) return;
      lastFetchRef.current = Date.now();
      setRefreshing(true);

      void fetchClientPortal(activeCode, activeClientId).then((result) => {
        if (cancelled) return;
        if (result.ok) {
          setPortalState({
            loadedKey: portalKey,
            data: result.data,
            error: null,
            errorStatus: null,
          });
        }
        setRefreshing(false);
      });
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        triggerSilentRefresh();
      }
    }

    window.addEventListener("focus", triggerSilentRefresh);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", triggerSilentRefresh);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [activeCode, activeClientId, portalKey]);

  async function handleManualRefresh() {
    if (refreshing) return;
    setRefreshing(true);
    setActionError(null);
    lastFetchRef.current = Date.now();
    const result = await fetchClientPortal(activeCode, activeClientId);
    if (result.ok) {
      setPortalState({
        loadedKey: portalKey,
        data: result.data,
        error: null,
        errorStatus: null,
      });
    } else {
      setPortalState({
        loadedKey: portalKey,
        data: null,
        error: result.error,
        errorStatus: result.status,
      });
    }
    setRefreshing(false);
  }

  const dayGroups = useMemo<PortalDayGroup[]>(() => {
    const map = new Map<string, PortalDayGroup>();
    for (const meal of data?.meals ?? []) {
      const iso = getMealDayIsoKey(meal.created_at);
      const existing = map.get(iso);
      if (existing) {
        existing.items.push(meal);
      } else {
        map.set(iso, {
          iso,
          firstCreatedAt: meal.created_at,
          items: [meal],
        });
      }
    }
    return [...map.values()];
  }, [data?.meals]);

  function handleCodeSwitch(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = codeDraft.trim().toUpperCase();
    if (!cleaned) return;
    setCodeDrawerOpen(false);
    setSelectedDayIso(null);
    router.push(`/danisan?code=${encodeURIComponent(cleaned)}`);
  }

  function handleClientSwitch(nextClientId: string) {
    if (!data || !nextClientId) return;
    setSelectedDayIso(null);
    setActionError(null);
    router.push(
      `/danisan?code=${encodeURIComponent(data.clinic.access_code)}&clientId=${encodeURIComponent(nextClientId)}`
    );
  }

  async function appendMealAndRefresh(meal: ClientPortalMeal) {
    setActionError(null);
    setPortalState((prev) => {
      if (!prev.data || prev.loadedKey !== portalKey) return prev;
      const withoutDup = prev.data.meals.filter((m) => m.id !== meal.id);
      return {
        ...prev,
        data: {
          ...prev.data,
          meals: [meal, ...withoutDup],
          fetched_at: new Date().toISOString(),
        },
      };
    });
    setSelectedDayIso(getMealDayIsoKey(meal.created_at));
    await handleManualRefresh();
  }

  async function handleMealCreated(response: ClientPortalAnalyzeResponse) {
    await appendMealAndRefresh(response.meal);
  }

  async function handleManualMealCreated(meal: ClientPortalMeal) {
    await appendMealAndRefresh(meal);
  }

  async function handleAdjustWater(deltaMl: number) {
    if (!data) return;
    setActionError(null);
    try {
      const res = await fetch("/api/client-portal/water", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinicCode: data.clinic.access_code,
          clientId: data.client.id,
          deltaMl,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        amount_ml?: number;
        error?: string;
      };
      if (!res.ok || typeof payload.amount_ml !== "number") {
        setActionError(
          payload.error ?? "Su tüketimi güncellenemedi. Lütfen tekrar deneyin."
        );
        return;
      }
      const nextWaterMl = payload.amount_ml;
      setPortalState((prev) => {
        if (!prev.data || prev.loadedKey !== portalKey) return prev;
        return {
          ...prev,
          data: {
            ...prev.data,
            today_water_ml: nextWaterMl,
            fetched_at: new Date().toISOString(),
          },
        };
      });
    } catch {
      setActionError("Su tüketimi güncellenirken bağlantı hatası oluştu.");
    }
  }

  async function handleAddWeight(input: {
    weight_kg: number;
    note: string | null;
  }): Promise<string | null> {
    if (!data) return "Aktif danışan bilgisi bulunamadı.";
    try {
      const res = await fetch("/api/client-portal/weight", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinicCode: data.clinic.access_code,
          clientId: data.client.id,
          weight_kg: input.weight_kg,
          note: input.note,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        log?: ClientWeightLog;
        latest_weight_kg?: number;
        error?: string;
      };
      if (!res.ok || !payload.log) {
        return payload.error ?? "Tartım kaydı eklenemedi.";
      }
      const newLog = payload.log;
      setPortalState((prev) => {
        if (!prev.data || prev.loadedKey !== portalKey) return prev;
        return {
          ...prev,
          data: {
            ...prev.data,
            client: {
              ...prev.data.client,
              weight_kg: payload.latest_weight_kg ?? newLog.weight_kg,
            },
            weight_logs: [...prev.data.weight_logs, newLog],
            fetched_at: new Date().toISOString(),
          },
        };
      });
      return null;
    } catch {
      return "Tartım kaydedilirken bağlantı hatası oluştu.";
    }
  }

  async function handleDeleteWeight(logId: string): Promise<string | null> {
    if (!data) return "Aktif danışan bilgisi bulunamadı.";
    try {
      const res = await fetch("/api/client-portal/weight", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinicCode: data.clinic.access_code,
          clientId: data.client.id,
          logId,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        deleted?: boolean;
        latest_weight_kg?: number | null;
        error?: string;
      };
      if (!res.ok || !payload.deleted) {
        return payload.error ?? "Tartım kaydı silinemedi.";
      }
      setPortalState((prev) => {
        if (!prev.data || prev.loadedKey !== portalKey) return prev;
        return {
          ...prev,
          data: {
            ...prev.data,
            client: {
              ...prev.data.client,
              weight_kg:
                payload.latest_weight_kg !== undefined
                  ? payload.latest_weight_kg
                  : null,
            },
            weight_logs: prev.data.weight_logs.filter((l) => l.id !== logId),
            fetched_at: new Date().toISOString(),
          },
        };
      });
      return null;
    } catch {
      return "Tartım silinirken bağlantı hatası oluştu.";
    }
  }

  async function handleDeleteMeal(meal: ClientPortalMeal) {
    if (!data) return;
    setActionError(null);

    try {
      const res = await fetch("/api/client-portal/meals", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mealId: meal.id,
          clinicCode: data.clinic.access_code,
          clientId: data.client.id,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        deleted?: boolean;
        error?: string;
      };

      if (!res.ok || !payload.deleted) {
        setActionError(
          payload.error ?? "Öğün silinemedi. Lütfen tekrar deneyin."
        );
        return;
      }

      setPortalState((prev) => {
        if (!prev.data || prev.loadedKey !== portalKey) return prev;
        return {
          ...prev,
          data: {
            ...prev.data,
            meals: prev.data.meals.filter((item) => item.id !== meal.id),
            fetched_at: new Date().toISOString(),
          },
        };
      });
    } catch {
      setActionError("Öğün silinirken bağlantı hatası oluştu.");
    }
  }

  const accent =
    data?.clinic && HEX.test(data.clinic.primary_color)
      ? data.clinic.primary_color
      : "#0F5132";
  const secondary =
    data?.clinic && HEX.test(data.clinic.secondary_color)
      ? data.clinic.secondary_color
      : "#144D36";

  const syncedTimeLabel = data?.fetched_at
    ? new Date(data.fetched_at).toLocaleTimeString("tr-TR", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : null;

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F7F5F0] px-4 text-[#18221D]">
        <Loader2 className="animate-spin text-[#0F5132]" size={26} />
        <p className="text-xs font-medium text-[#5B6861]">
          Danışan portalı yükleniyor ({activeCode.toUpperCase()})...
        </p>
      </div>
    );
  }

  if (error || !data) {
    const isInvalidInviteError = errorStatus === 404 || errorStatus === 400;
    const errorTitle = isInvalidInviteError
      ? "Klinik Daveti Doğrulanamadı"
      : "Portal Verileri Yüklenemedi";

    return (
      <main className="flex min-h-screen items-center justify-center bg-[#F7F5F0] px-4 py-10 text-[#18221D]">
        <div className="w-full max-w-md rounded-3xl border border-[#E5E1D8] bg-white p-7 text-center shadow-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
            <AlertCircle size={24} />
          </div>
          <h1 className="font-display mt-4 text-xl font-semibold text-[#18221D]">
            {errorTitle}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-[#5B6861]">
            {error ??
              (isInvalidInviteError
                ? "Geçersiz klinik davet kodu."
                : "Sunucu veya veri bağlantısı sırasında bir sorun oluştu.")}
          </p>

          {!isInvalidInviteError && (
            <button
              type="button"
              onClick={() => void handleManualRefresh()}
              disabled={refreshing}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0F5132] py-3 text-sm font-semibold text-white transition hover:bg-[#0B3F27] disabled:opacity-65"
            >
              <RefreshCw
                size={15}
                className={refreshing ? "animate-spin" : ""}
              />
              {refreshing ? "Yeniden Deneniyor..." : "Tekrar Dene"}
            </button>
          )}

          <form onSubmit={handleCodeSwitch} className="mt-5 space-y-3 text-left">
            <label
              htmlFor="retry-clinic-code"
              className="block text-[11px] font-semibold uppercase tracking-wide text-[#4D5A53]"
            >
              {isInvalidInviteError
                ? "Başka Bir Klinik Davet Kodu Deneyin"
                : "Klinik Davet Kodu"}
            </label>
            <input
              id="retry-clinic-code"
              type="text"
              value={codeDraft}
              onChange={(e) => setCodeDraft(e.target.value.toUpperCase())}
              placeholder={DEFAULT_PORTAL_CODE}
              className="w-full rounded-xl border border-[#E5E1D8] bg-[#FAFAF8] px-4 py-3 font-mono text-sm font-semibold tracking-widest text-[#18221D] uppercase outline-none focus:border-[#0F5132] focus:bg-white"
            />
            <button
              type="submit"
              className={`w-full rounded-xl py-3 text-sm font-semibold transition ${
                isInvalidInviteError
                  ? "bg-[#0F5132] text-white hover:bg-[#0B3F27]"
                  : "border border-[#E5E1D8] bg-[#FAFAF8] text-[#18221D] hover:bg-[#F7F5F0]"
              }`}
            >
              Portalı Aç
            </button>
          </form>

          <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-xs">
            <button
              type="button"
              onClick={() =>
                router.push(`/danisan?code=${DEFAULT_PORTAL_CODE}`)
              }
              className="font-mono font-semibold text-[#0F5132] hover:underline"
            >
              {DEFAULT_PORTAL_CODE} ile dene
            </button>
            <span className="text-[#D5D0C5]">·</span>
            <Link
              href="/login"
              className="font-semibold text-[#4D5A53] hover:text-[#18221D]"
            >
              Rol Seçimine Dön
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F5F0] pb-14 text-[#18221D]">
      {/* White-Label Klinik Üst Barı */}
      <header
        className="border-b border-[#0B3B24]/25 text-white"
        style={{
          background: `linear-gradient(135deg, ${accent} 0%, ${secondary} 100%)`,
        }}
      >
        <div className="mx-auto max-w-2xl px-4 py-5 sm:px-6">
          {/* Üst Geçiş & Yenile Çubuğu */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Link
                href="/"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/12 px-3 py-1.5 font-semibold text-white/95 backdrop-blur-xs transition hover:bg-white/22"
              >
                <Stethoscope size={13} />
                Klinik Paneline Geç
              </Link>
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/8 px-3 py-1.5 font-medium text-white/85 transition hover:bg-white/18 hover:text-white"
              >
                <ArrowLeftRight size={12} />
                Rol Seçimi
              </Link>
            </div>

            <button
              type="button"
              onClick={() => void handleManualRefresh()}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/12 px-3 py-1.5 font-semibold text-white backdrop-blur-xs transition hover:bg-white/22 disabled:opacity-65"
            >
              <RefreshCw
                size={12}
                className={refreshing ? "animate-spin" : ""}
              />
              <span>{refreshing ? "Yenileniyor" : "Yenile"}</span>
            </button>
          </div>

          {/* Klinik Marka ve Aktif Danışan Bilgisi */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3.5">
              {data.clinic.logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={data.clinic.logo_url}
                  alt={data.clinic.name}
                  className="h-12 w-12 rounded-2xl border border-white/25 object-cover"
                />
              ) : (
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/25 bg-white/15 text-white">
                  <Leaf size={22} />
                </div>
              )}
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-widest text-white/75">
                  Danışan Portalı
                </p>
                <h1 className="font-display text-2xl font-semibold tracking-tight text-white">
                  {data.clinic.name}
                </h1>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setCodeDrawerOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-white/20 bg-white/12 px-3.5 py-2 text-left transition hover:bg-white/20"
            >
              <KeyRound size={13} className="text-white/80" />
              <div>
                <div className="text-[9px] font-semibold uppercase tracking-wider text-white/70">
                  Klinik Kodu
                </div>
                <div className="font-mono text-xs font-semibold tracking-widest text-white">
                  {data.clinic.access_code}
                </div>
              </div>
            </button>
          </div>

          {/* Aktif Danışan (+ Demo Geçiş Modu Seçici) & Son Senkronizasyon Satırı */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/15 bg-black/12 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <UserCheck size={14} className="text-emerald-200" />
              <span className="text-white/80">Aktif Danışan:</span>
              {Array.isArray(data.clients) && data.clients.length > 1 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    aria-label="Demo Geçiş Modu: Aktif danışanı değiştir"
                    value={data.client.id}
                    onChange={(e) => handleClientSwitch(e.target.value)}
                    className="rounded-lg border border-white/25 bg-white/15 px-2.5 py-1 text-xs font-semibold text-white outline-none transition hover:bg-white/25 focus:border-white"
                  >
                    {data.clients.map((item) => (
                      <option
                        key={item.id}
                        value={item.id}
                        className="text-[#18221D]"
                      >
                        {item.full_name}
                      </option>
                    ))}
                  </select>
                  <span
                    title="Canlı sunum kolaylığı için açık; üretim ortamında her danışana özel bireysel magic-link ile kilitlenir."
                    className="rounded-full border border-amber-200/40 bg-amber-400/20 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-amber-100"
                  >
                    Demo Geçiş Modu
                  </span>
                </div>
              ) : (
                <strong className="font-semibold text-white">
                  {data.client.full_name}
                </strong>
              )}
            </div>
            {syncedTimeLabel && (
              <span className="font-mono text-[11px] text-white/75">
                Canlı · {syncedTimeLabel}
              </span>
            )}
          </div>

          {/* Açılır Kod Değiştirme Çubuğu */}
          {codeDrawerOpen && (
            <form
              onSubmit={handleCodeSwitch}
              className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl border border-white/20 bg-white/12 p-3 backdrop-blur-xs"
            >
              <input
                type="text"
                value={codeDraft}
                onChange={(e) => setCodeDraft(e.target.value.toUpperCase())}
                placeholder={DEFAULT_PORTAL_CODE}
                className="min-w-0 flex-1 rounded-xl border border-white/25 bg-white px-3.5 py-2 font-mono text-xs font-semibold tracking-widest text-[#18221D] uppercase outline-none"
              />
              <button
                type="submit"
                className="rounded-xl bg-[#18221D] px-4 py-2 text-xs font-semibold text-white transition hover:bg-black/80"
              >
                Kodu Uygula
              </button>
            </form>
          )}
        </div>
      </header>

      {/* Ana Mobil-Öncelikli İçerik (Masaüstünde Merkezli max-w-2xl) */}
      <main className="mx-auto max-w-2xl space-y-6 px-4 pt-6 sm:px-6">
        {actionError && (
          <p
            role="alert"
            className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
          >
            {actionError}
          </p>
        )}

        {/* Sana Özel Haftalık Odak, Hedef & Alerji Özeti */}
        {(data.client.weekly_focus_note ||
          data.client.primary_goal ||
          normalizeStringArray(data.client.allergies).length > 0 ||
          normalizeStringArray(data.client.dietary_tags).length > 0) && (
          <section
            aria-label="Sana Özel Haftalık Odak ve Profil Özeti"
            className="rounded-3xl border border-[#0F5132]/20 bg-white p-5 shadow-2xs sm:p-6"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#0F5132]">
                <Sparkles size={13} />
                Sana Özel Haftalık Odak
              </span>
              {data.client.primary_goal && (
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
                  style={{ backgroundColor: accent }}
                >
                  <Target size={11} />
                  {data.client.primary_goal}
                </span>
              )}
            </div>

            {data.client.weekly_focus_note && (
              <p className="mt-2.5 rounded-2xl border border-[#0F5132]/15 bg-[#0F5132]/[0.05] px-4 py-3 text-sm leading-relaxed text-[#18221D]">
                {data.client.weekly_focus_note}
              </p>
            )}

            {(normalizeStringArray(data.client.allergies).length > 0 ||
              normalizeStringArray(data.client.dietary_tags).length > 0) && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {normalizeStringArray(data.client.allergies).map((allergy) => (
                  <span
                    key={allergy}
                    className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-800"
                  >
                    <AlertTriangle size={11} className="text-rose-600" />
                    Alerji: {allergy}
                  </span>
                ))}
                {normalizeStringArray(data.client.dietary_tags).map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-[#E5E1D8] bg-[#F7F5F0] px-2.5 py-1 text-[11px] font-semibold text-[#3E4C45]"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Belirgin Canlı Öğün Ekleme Kartı (Fotoğraf + Manuel) */}
        <section
          aria-label="Yeni Öğün Ekle"
          className="rounded-3xl border border-[#0F5132]/20 bg-white p-5 shadow-sm sm:p-6"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#0F5132]">
                Canlı AI &amp; Diyetisyen Senkronizasyonu
              </span>
              <h2 className="font-display mt-1 text-xl font-semibold tracking-tight text-[#18221D]">
                Öğününüzü Ekleyin
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#5B6861]">
                Tabak fotoğrafını AI ile analiz ettirin veya manuel öğün girin;
                diyetisyeniniz onaylayıp kalibre etsin.
              </p>
            </div>

            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              style={{ backgroundColor: accent }}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-95"
            >
              <Camera size={17} />
              Öğün Fotoğrafı / Manuel Ekle
            </button>
          </div>
        </section>

        {/* Günlük Kalori & 3 Makro Özeti */}
        <ClientDailySummaryCard
          client={data.client}
          dayGroups={dayGroups}
          selectedDayIso={selectedDayIso}
          onSelectDay={setSelectedDayIso}
          accent={accent}
        />

        {/* Kalan Hedefe Göre Ne Yesem? (Çift Katmanlı Alerji-Güvenli Öneri Motoru) */}
        <ClientMealSuggestionsCard
          clinicCode={data.clinic.access_code}
          client={data.client}
          meals={data.meals}
          accent={accent}
          onMealAdded={handleManualMealCreated}
        />

        {/* Günlük Su Takibi (+250 / -250 ml) */}
        <ClientWaterCard
          amountMl={data.today_water_ml ?? 0}
          goalMl={data.client.daily_water_goal_ml}
          accent={accent}
          onAdjustWater={handleAdjustWater}
        />

        {/* Kilo & Hedef İlerleme Grafiği */}
        <WeightProgressCard
          weightLogs={data.weight_logs ?? []}
          currentWeightKg={data.client.weight_kg}
          targetWeightKg={data.client.target_weight_kg}
          accent={accent}
          onAddWeight={handleAddWeight}
          onDeleteWeight={handleDeleteWeight}
        />

        {/* Günlük 10 Mikro Besin Özeti (Mevcut MicronutrientRings + MicronutrientModal) */}
        <MicronutrientRings
          client={data.client}
          meals={data.meals}
          accent={accent}
        />

        {/* İki Yönlü Canlı HITL Öğün Akışı */}
        <ClientMealFeed
          meals={data.meals}
          accent={accent}
          onAddMeal={() => setUploadOpen(true)}
          onDeleteMeal={handleDeleteMeal}
        />

        {/* Çatı Marka Alt İmzası */}
        <footer className="flex items-center justify-center gap-2 border-t border-[#E5E1D8]/80 pt-5 text-[11px] text-[#6B7871]">
          <BrandLogo compact size="sm" />
          <span className="font-medium">Kalibra Klinik Altyapısı</span>
        </footer>
      </main>

      {/* Öğün Fotoğrafı Yükleme + Manuel Öğün Ekleme Modalı */}
      {uploadOpen && (
        <ClientMealUploadModal
          clinicName={data.clinic.name}
          clinicCode={data.clinic.access_code}
          clientId={data.client.id}
          accent={accent}
          onClose={() => setUploadOpen(false)}
          onMealCreated={handleMealCreated}
          onManualMealCreated={handleManualMealCreated}
        />
      )}
    </div>
  );
}

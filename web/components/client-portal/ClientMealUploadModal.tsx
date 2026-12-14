"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  FileImage,
  ImagePlus,
  Loader2,
  PenLine,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import {
  getConfidenceBadgeMeta,
  normalizeConfidencePercent,
} from "@/lib/calibration";
import { MEAL_ESTIMATE_CDSS_DISCLAIMER } from "@/lib/micronutrients";
import { MEAL_CONTEXT_OPTIONS } from "@/lib/personalization";
import type {
  ClientPortalAnalyzeResponse,
  ClientPortalMeal,
  MealType,
} from "@/lib/types";

type Props = {
  clinicName: string;
  clinicCode: string;
  clientId: string;
  accent: string;
  onClose: () => void;
  onMealCreated: (response: ClientPortalAnalyzeResponse) => Promise<void> | void;
  onManualMealCreated: (meal: ClientPortalMeal) => Promise<void> | void;
};

type CompressedImage = {
  dataUrl: string;
  base64: string;
  mimeType: "image/jpeg";
  originalBytes: number;
  compressedBytes: number;
  width: number;
  height: number;
  fileName: string;
};

const MEAL_TYPE_OPTIONS: ReadonlyArray<{ value: MealType; label: string }> = [
  { value: "sabah", label: "Sabah" },
  { value: "öğle", label: "Öğle" },
  { value: "akşam", label: "Akşam" },
  { value: "ara", label: "Ara" },
];

const ANALYSIS_STAGES = [
  "Görsel optimize ediliyor ve tabak porsiyonu taranıyor...",
  "Kliniğinizin uzman kalibrasyon standartları yükleniyor...",
  "Makro ve 10 klinik mikro besin profili hesaplanıyor...",
  "Kalori aralığı derleniyor ve diyetisyene iletiliyor...",
] as const;

const MAX_CANVAS_WIDTH = 768;
const JPEG_QUALITY = 0.75;
const MAX_COMPRESSED_BYTES = 3.5 * 1024 * 1024;

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

function formatElapsedSeconds(ms: number): string {
  const sec = Math.max(0, ms / 1000);
  const [whole, frac] = sec.toFixed(1).split(".");
  return `${whole.padStart(2, "0")}.${frac} sn`;
}

function estimateBase64Bytes(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function getDefaultMealType(): MealType {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) return "sabah";
  if (hour >= 11 && hour < 16) return "öğle";
  if (hour >= 18 || hour < 5) return "akşam";
  return "ara";
}

function getStageIndex(progress: number): number {
  if (progress >= 100) return ANALYSIS_STAGES.length;
  if (progress >= 72) return 3;
  if (progress >= 46) return 2;
  if (progress >= 20) return 1;
  return 0;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(
        new Error(
          "Görsel dosyası okunamadı. Lütfen geçerli bir yemek fotoğrafı seçin."
        )
      );
    };
    img.src = objectUrl;
  });
}

async function compressImageWithCanvas(file: File): Promise<CompressedImage> {
  const img = await loadImageElement(file);
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;

  if (!naturalW || !naturalH) {
    throw new Error("Görsel boyutları çözümlenemedi.");
  }

  const scale = naturalW > MAX_CANVAS_WIDTH ? MAX_CANVAS_WIDTH / naturalW : 1;
  const targetW = Math.max(1, Math.round(naturalW * scale));
  const targetH = Math.max(1, Math.round(naturalH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = targetW;
  canvas.height = targetH;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Tarayıcı Canvas 2D bağlamı başlatılamadı.");
  }

  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  let base64 = dataUrl.split(",")[1] ?? "";
  let compressedBytes = estimateBase64Bytes(base64);

  if (compressedBytes > MAX_COMPRESSED_BYTES) {
    dataUrl = canvas.toDataURL("image/jpeg", 0.68);
    base64 = dataUrl.split(",")[1] ?? "";
    compressedBytes = estimateBase64Bytes(base64);
  }

  return {
    dataUrl,
    base64,
    mimeType: "image/jpeg",
    originalBytes: file.size,
    compressedBytes,
    width: targetW,
    height: targetH,
    fileName: file.name || "ogun-fotografi.jpg",
  };
}

export default function ClientMealUploadModal({
  clinicName,
  clinicCode,
  clientId,
  accent,
  onClose,
  onMealCreated,
  onManualMealCreated,
}: Props) {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const [activeTab, setActiveTab] = useState<"photo" | "manual">("photo");
  const [mealType, setMealType] = useState<MealType>(getDefaultMealType);
  const [mealContext, setMealContext] = useState<string>("Ev Yemeği");
  const [image, setImage] = useState<CompressedImage | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<{
    message: string;
    details?: string;
    canRetry?: boolean;
  } | null>(null);
  const [result, setResult] = useState<ClientPortalAnalyzeResponse | null>(
    null
  );

  // Manuel öğün sekmesi state'leri
  const [manualDishName, setManualDishName] = useState("");
  const [manualPortion, setManualPortion] = useState("");
  const [manualCalories, setManualCalories] = useState("");
  const [manualProtein, setManualProtein] = useState("");
  const [manualCarbs, setManualCarbs] = useState("");
  const [manualFat, setManualFat] = useState("");
  const [manualSaving, setManualSaving] = useState(false);
  const [manualError, setManualError] = useState<string | null>(null);
  const [manualSavedMeal, setManualSavedMeal] =
    useState<ClientPortalMeal | null>(null);

  const modalBusy = analyzing || manualSaving;

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !modalBusy) onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [modalBusy, onClose]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Asimptotik ilerleme çubuğu: 0% -> ~96% (uzayan analizlerde de donmadan akmaya devam eder)
  useEffect(() => {
    if (!analyzing || completing) return;

    const startedAt = performance.now();
    const timer = window.setInterval(() => {
      const elapsed = performance.now() - startedAt;
      setElapsedMs(elapsed);
      const seconds = elapsed / 1000;
      const fastPhase = 82 * (1 - Math.exp(-seconds / 6.0));
      const tailPhase = 10 * (1 - Math.exp(-seconds / 34.0));
      const asymptotic = Math.min(96, 4 + fastPhase + tailPhase);
      setProgress(asymptotic);
    }, 80);

    return () => window.clearInterval(timer);
  }, [analyzing, completing]);

  async function handleFileSelected(file: File | null | undefined) {
    if (!file) return;
    setError(null);
    setResult(null);

    if (file.type && !file.type.toLowerCase().startsWith("image/")) {
      setError({
        message:
          "Desteklenmeyen dosya formatı. Lütfen bir yemek fotoğrafı seçin.",
      });
      return;
    }

    setCompressing(true);
    try {
      const compressed = await compressImageWithCanvas(file);
      if (compressed.compressedBytes > MAX_COMPRESSED_BYTES) {
        setError({
          message:
            "Sıkıştırılmış görsel hala çok büyük. Lütfen daha küçük bir fotoğraf seçin.",
        });
        return;
      }
      setImage(compressed);
    } catch (err) {
      setError({
        message:
          err instanceof Error
            ? err.message
            : "Görsel sıkıştırılırken beklenmeyen bir hata oluştu.",
      });
    } finally {
      setCompressing(false);
    }
  }

  async function handleAnalyze() {
    if (!image || analyzing) return;

    setAnalyzing(true);
    setCompleting(false);
    setProgress(4);
    setElapsedMs(0);
    setError(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const response = await fetch("/api/client-portal/analyze-meal", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          imageBase64: image.base64,
          mimeType: image.mimeType,
          mealType,
          mealContext,
          clinicCode,
          clientId,
        }),
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => ({}))) as Partial<
        ClientPortalAnalyzeResponse & { error?: string; details?: string }
      >;

      if (!response.ok || !payload.analysis || !payload.meal) {
        setError({
          message:
            payload.error ||
            `Öğün analizi tamamlanamadı (HTTP ${response.status}).`,
          details:
            typeof payload.details === "string" ? payload.details : undefined,
          canRetry: true,
        });
        return;
      }

      const typedResponse = payload as ClientPortalAnalyzeResponse;

      setCompleting(true);
      setProgress(100);
      await Promise.all([
        onMealCreated(typedResponse),
        new Promise((resolve) => window.setTimeout(resolve, 360)),
      ]);
      setResult(typedResponse);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError({
          message: "Analiz isteği kullanıcı tarafından iptal edildi.",
          canRetry: true,
        });
        return;
      }
      const msg =
        err instanceof Error ? err.message : "Ağ bağlantısı kesildi.";
      setError({
        message:
          "AI analiz servisine bağlanılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin.",
        details: msg,
        canRetry: true,
      });
    } finally {
      abortControllerRef.current = null;
      setAnalyzing(false);
      setCompleting(false);
    }
  }

  function handleCancelAnalysis() {
    abortControllerRef.current?.abort();
  }

  function resetUpload() {
    abortControllerRef.current?.abort();
    setImage(null);
    setResult(null);
    setError(null);
    setProgress(0);
    setElapsedMs(0);
    if (cameraInputRef.current) cameraInputRef.current.value = "";
    if (galleryInputRef.current) galleryInputRef.current.value = "";
  }

  function resetManualForm() {
    setManualDishName("");
    setManualPortion("");
    setManualCalories("");
    setManualProtein("");
    setManualCarbs("");
    setManualFat("");
    setManualError(null);
    setManualSavedMeal(null);
  }

  async function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (manualSaving) return;

    const cleanedDish = manualDishName.trim();
    if (cleanedDish.length < 2) {
      setManualError("Lütfen yemek adını girin (en az 2 karakter).");
      return;
    }

    const kcalNum = Number(manualCalories);
    if (!Number.isFinite(kcalNum) || kcalNum < 0 || kcalNum > 10000) {
      setManualError(
        "Lütfen 0–10000 kcal arasında geçerli bir tahmini kalori girin."
      );
      return;
    }

    setManualSaving(true);
    setManualError(null);

    try {
      const response = await fetch("/api/client-portal/meals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinicCode,
          clientId,
          dishName: cleanedDish,
          portionLabel: manualPortion.trim() || undefined,
          mealType,
          mealContext,
          calories: Math.round(kcalNum),
          protein: manualProtein.trim() ? Number(manualProtein) : 0,
          carbs: manualCarbs.trim() ? Number(manualCarbs) : 0,
          fat: manualFat.trim() ? Number(manualFat) : 0,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        meal?: ClientPortalMeal;
        error?: string;
      };

      if (!response.ok || !payload.meal) {
        setManualError(
          payload.error ?? "Manuel öğün kaydedilemedi. Lütfen tekrar deneyin."
        );
        return;
      }

      await onManualMealCreated(payload.meal);
      setManualSavedMeal(payload.meal);
    } catch {
      setManualError(
        "Sunucuya ulaşılamadı. İnternet bağlantınızı kontrol edip tekrar deneyin."
      );
    } finally {
      setManualSaving(false);
    }
  }

  const activeStageIndex = getStageIndex(progress);
  const confidencePct = result
    ? normalizeConfidencePercent(result.analysis.ai_confidence_score)
    : null;
  const confidenceMeta =
    confidencePct !== null ? getConfidenceBadgeMeta(confidencePct) : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="client-meal-upload-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#18221D]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !modalBusy) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl border border-[#E5E1D8] bg-white shadow-2xl sm:max-w-xl sm:rounded-3xl">
        {/* Başlık */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-[#E5E1D8] bg-white/95 px-5 py-4 backdrop-blur sm:px-6 sm:py-5">
          <div>
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
              style={{ backgroundColor: accent }}
            >
              {activeTab === "photo" ? (
                <Camera size={12} />
              ) : (
                <PenLine size={12} />
              )}
              {activeTab === "photo" ? "AI Öğün Analizi" : "Hızlı Manuel Kayıt"}
            </span>
            <h2
              id="client-meal-upload-title"
              className="font-display mt-2 text-xl font-semibold tracking-tight text-[#18221D]"
            >
              Öğün Ekle
            </h2>
            <p className="mt-0.5 text-xs text-[#5B6861]">
              Tabak fotoğrafını AI ile analiz ettirin veya manuel öğün girin;
              kayıt uzman onayına düşer.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={modalBusy}
            aria-label="Kapat"
            className="rounded-xl p-2 text-[#6B7871] transition hover:bg-[#F7F5F0] hover:text-[#18221D] disabled:opacity-50"
          >
            <X size={20} />
          </button>
        </div>

        <div className="space-y-5 px-5 py-5 sm:px-6">
          {/* 2 Sekme: Fotoğrafla AI Analiz (Varsayılan) / Manuel Öğün Ekle */}
          {!analyzing && !result && !manualSavedMeal && (
            <div
              role="tablist"
              aria-label="Öğün ekleme yöntemi"
              className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[#E5E1D8] bg-[#F7F5F0] p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "photo"}
                onClick={() => setActiveTab("photo")}
                style={
                  activeTab === "photo"
                    ? { backgroundColor: accent }
                    : undefined
                }
                className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                  activeTab === "photo"
                    ? "text-white shadow-2xs"
                    : "text-[#4D5A53] hover:text-[#18221D]"
                }`}
              >
                <Camera size={14} />
                Fotoğrafla AI Analiz
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "manual"}
                onClick={() => setActiveTab("manual")}
                style={
                  activeTab === "manual"
                    ? { backgroundColor: accent }
                    : undefined
                }
                className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold transition ${
                  activeTab === "manual"
                    ? "text-white shadow-2xs"
                    : "text-[#4D5A53] hover:text-[#18221D]"
                }`}
              >
                <PenLine size={14} />
                Manuel Öğün Ekle
              </button>
            </div>
          )}

          {activeTab === "manual" ? (
            manualSavedMeal ? (
              <div className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950">
                  <Clock
                    size={16}
                    className="mt-0.5 shrink-0 text-amber-700"
                  />
                  <div>
                    <p className="font-semibold text-amber-950">
                      Manuel öğününüz kaydedildi · Uzman İncelemesi Bekleniyor
                    </p>
                    <p className="mt-0.5 text-amber-900/90">
                      Diyetisyeniniz kontrol edip onayladığında kesin değerler
                      ve notu ekranınıza yansıyacaktır.
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-4">
                  <h3 className="font-display text-lg font-semibold text-[#18221D]">
                    {manualSavedMeal.dish_name}
                  </h3>
                  {manualSavedMeal.portion_label && (
                    <p className="text-xs text-[#5B6861]">
                      {manualSavedMeal.portion_label}
                    </p>
                  )}
                  <div className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                    <div className="rounded-xl border border-[#E5E1D8] bg-white py-2.5">
                      <div className="font-mono text-sm font-semibold text-[#18221D]">
                        {manualSavedMeal.total_calories ?? 0} kcal
                      </div>
                      <div className="mt-0.5 text-[10px] text-[#5B6861]">
                        Tahmini Kalori
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#E5E1D8] bg-white py-2.5">
                      <div className="font-mono text-sm font-semibold text-[#18221D]">
                        {manualSavedMeal.macros.protein}g
                      </div>
                      <div className="mt-0.5 text-[10px] text-[#5B6861]">
                        Protein
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#E5E1D8] bg-white py-2.5">
                      <div className="font-mono text-sm font-semibold text-[#18221D]">
                        {manualSavedMeal.macros.carbs}g
                      </div>
                      <div className="mt-0.5 text-[10px] text-[#5B6861]">
                        Karb.
                      </div>
                    </div>
                    <div className="rounded-xl border border-[#E5E1D8] bg-white py-2.5">
                      <div className="font-mono text-sm font-semibold text-[#18221D]">
                        {manualSavedMeal.macros.fat}g
                      </div>
                      <div className="mt-0.5 text-[10px] text-[#5B6861]">
                        Yağ
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex gap-3">
                  <button
                    type="button"
                    onClick={resetManualForm}
                    className="flex-1 rounded-xl border border-[#E5E1D8] bg-white py-3 text-sm font-semibold text-[#2F3B34] transition hover:bg-[#F7F5F0]"
                  >
                    Başka Öğün Ekle
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    style={{ backgroundColor: accent }}
                    className="flex-1 rounded-xl py-3 text-sm font-semibold text-white shadow-xs transition hover:opacity-95"
                  >
                    Portala Dön
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleManualSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="manual-dish-name"
                    className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5B6861]"
                  >
                    Yemek Adı *
                  </label>
                  <input
                    id="manual-dish-name"
                    type="text"
                    required
                    disabled={manualSaving}
                    value={manualDishName}
                    onChange={(e) => setManualDishName(e.target.value)}
                    placeholder="Örn. Yulaf Lapası + Muz & Ceviz"
                    className="w-full rounded-xl border border-[#E5E1D8] bg-[#FAFAF8] px-3.5 py-2.5 text-sm font-medium text-[#18221D] outline-none transition focus:border-[#0F5132] focus:bg-white"
                  />
                </div>

                <div>
                  <label
                    htmlFor="manual-portion"
                    className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5B6861]"
                  >
                    Porsiyon (Opsiyonel)
                  </label>
                  <input
                    id="manual-portion"
                    type="text"
                    disabled={manualSaving}
                    value={manualPortion}
                    onChange={(e) => setManualPortion(e.target.value)}
                    placeholder="Örn. 1 kase (~250g)"
                    className="w-full rounded-xl border border-[#E5E1D8] bg-[#FAFAF8] px-3.5 py-2.5 text-sm text-[#18221D] outline-none transition focus:border-[#0F5132] focus:bg-white"
                  />
                </div>

                <div>
                  <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[#5B6861]">
                    Öğün Tipi
                  </label>
                  <div className="grid grid-cols-4 gap-2">
                    {MEAL_TYPE_OPTIONS.map((opt) => {
                      const selected = mealType === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setMealType(opt.value)}
                          style={
                            selected
                              ? { backgroundColor: accent, borderColor: accent }
                              : undefined
                          }
                          className={`rounded-xl border py-2.5 text-xs font-semibold transition ${
                            selected
                              ? "text-white shadow-2xs"
                              : "border-[#E5E1D8] bg-white text-[#2F3B34] hover:border-[#CBC5B8] hover:bg-[#F7F5F0]"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[#5B6861]">
                    Öğün Bağlamı
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {MEAL_CONTEXT_OPTIONS.map((ctx) => {
                      const selected = mealContext === ctx;
                      return (
                        <button
                          key={ctx}
                          type="button"
                          onClick={() =>
                            setMealContext(selected ? "" : ctx)
                          }
                          style={
                            selected
                              ? { backgroundColor: accent, borderColor: accent }
                              : undefined
                          }
                          className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                            selected
                              ? "text-white shadow-2xs"
                              : "border-[#E5E1D8] bg-white text-[#2F3B34] hover:border-[#CBC5B8] hover:bg-[#F7F5F0]"
                          }`}
                        >
                          {ctx}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <label className="text-xs font-semibold text-[#3E4C45]">
                    Kalori (kcal) *
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      required
                      disabled={manualSaving}
                      value={manualCalories}
                      onChange={(e) => setManualCalories(e.target.value)}
                      placeholder="420"
                      className="mt-1.5 w-full rounded-xl border border-[#E5E1D8] bg-[#FAFAF8] px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition focus:border-[#0F5132] focus:bg-white"
                    />
                  </label>
                  <label className="text-xs font-semibold text-[#3E4C45]">
                    Protein (g)
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      disabled={manualSaving}
                      value={manualProtein}
                      onChange={(e) => setManualProtein(e.target.value)}
                      placeholder="18"
                      className="mt-1.5 w-full rounded-xl border border-[#E5E1D8] bg-[#FAFAF8] px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition focus:border-[#0F5132] focus:bg-white"
                    />
                  </label>
                  <label className="text-xs font-semibold text-[#3E4C45]">
                    Karb. (g)
                    <input
                      type="number"
                      min={0}
                      max={1500}
                      disabled={manualSaving}
                      value={manualCarbs}
                      onChange={(e) => setManualCarbs(e.target.value)}
                      placeholder="52"
                      className="mt-1.5 w-full rounded-xl border border-[#E5E1D8] bg-[#FAFAF8] px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition focus:border-[#0F5132] focus:bg-white"
                    />
                  </label>
                  <label className="text-xs font-semibold text-[#3E4C45]">
                    Yağ (g)
                    <input
                      type="number"
                      min={0}
                      max={500}
                      disabled={manualSaving}
                      value={manualFat}
                      onChange={(e) => setManualFat(e.target.value)}
                      placeholder="14"
                      className="mt-1.5 w-full rounded-xl border border-[#E5E1D8] bg-[#FAFAF8] px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition focus:border-[#0F5132] focus:bg-white"
                    />
                  </label>
                </div>

                {manualError && (
                  <p
                    role="alert"
                    className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
                  >
                    {manualError}
                  </p>
                )}

                <div
                  role="note"
                  className="flex items-start gap-2 rounded-xl border border-[#E5E1D8] bg-[#F7F5F0] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#5B6861]"
                >
                  <ShieldAlert
                    size={14}
                    className="mt-0.5 shrink-0 text-[#7D8882]"
                  />
                  <span>{MEAL_ESTIMATE_CDSS_DISCLAIMER}</span>
                </div>

                <div className="flex gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={manualSaving}
                    className="flex-1 rounded-xl border border-[#E5E1D8] bg-white py-3 text-sm font-semibold text-[#2F3B34] transition hover:bg-[#F7F5F0] disabled:opacity-60"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="submit"
                    disabled={manualSaving}
                    style={{ backgroundColor: accent }}
                    className="flex flex-[1.6] items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
                  >
                    {manualSaving ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <PenLine size={16} />
                    )}
                    Öğünü Kaydet ve Onaya Gönder
                  </button>
                </div>
              </form>
            )
          ) : analyzing ? (
            /* 4 Aşamalı Asimptotik İlerleme Paneli */
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-2xs"
                      style={{ backgroundColor: accent }}
                    >
                      {completing ? (
                        <CheckCircle2 size={18} />
                      ) : (
                        <Loader2 size={18} className="animate-spin" />
                      )}
                    </div>
                    <div>
                      <h3 className="font-display text-base font-semibold text-[#18221D]">
                        {completing
                          ? "Analiz Tamamlandı"
                          : "Öğününüz Analiz Ediliyor"}
                      </h3>
                      <p className="text-[11px] text-[#5B6861]">
                        {clinicName} · Klinik AI motoru
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    <div
                      className="font-mono text-lg font-semibold tracking-tight"
                      style={{ color: accent }}
                    >
                      %{Math.round(progress)}
                    </div>
                    <div className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[#5B6861]">
                      <Clock size={11} />
                      {formatElapsedSeconds(elapsedMs)}
                    </div>
                  </div>
                </div>

                {/* Asimptotik İlerleme Çubuğu */}
                <div
                  role="progressbar"
                  aria-valuenow={Math.round(progress)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Öğün analizi ilerleme durumu"
                  className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-[#EAE6DC]"
                >
                  <div
                    className="h-full rounded-full transition-[width] duration-300 ease-out"
                    style={{
                      width: `${Math.min(100, Math.max(0, progress))}%`,
                      backgroundColor: accent,
                    }}
                  />
                </div>

                {/* 4 Aşamalı Adım Göstergesi */}
                <ol className="mt-5 space-y-2.5">
                  {ANALYSIS_STAGES.map((stageLabel, idx) => {
                    const isDone = idx < activeStageIndex;
                    const isActive = idx === activeStageIndex && !completing;

                    return (
                      <li
                        key={stageLabel}
                        className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs transition-all duration-200 ${
                          isActive
                            ? "border-[#0F5132]/30 bg-white font-semibold text-[#18221D] shadow-2xs"
                            : isDone
                              ? "border-emerald-200/70 bg-emerald-50/40 text-emerald-900"
                              : "border-transparent bg-transparent text-[#7D8882]"
                        }`}
                      >
                        <span
                          className={`mt-0.5 flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-full text-[10px] ${
                            isDone
                              ? "bg-emerald-600 text-white"
                              : isActive
                                ? "bg-[#0F5132]/12 text-[#0F5132]"
                                : "border border-[#D5D0C5] bg-white text-[#8B9690]"
                          }`}
                        >
                          {isDone ? (
                            <Check size={11} strokeWidth={3} />
                          ) : isActive ? (
                            <Loader2 size={11} className="animate-spin" />
                          ) : (
                            idx + 1
                          )}
                        </span>
                        <span className="leading-snug">{stageLabel}</span>
                      </li>
                    );
                  })}
                </ol>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E1D8] pt-3 text-[11px] text-[#5B6861]">
                  <span>
                    {elapsedMs >= 15_000
                      ? "Detaylı görsel ve 10 mikro besin analizi sürüyor, tamamlandığında sonuç otomatik açılacak..."
                      : "Görsel analiz genellikle 6–15 saniye sürer"}
                  </span>
                </div>
              </div>

              {image && (
                <div className="flex items-center gap-3 rounded-2xl border border-[#E5E1D8] bg-white px-3.5 py-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={image.dataUrl}
                    alt="Analiz edilen tabak"
                    className="h-11 w-11 rounded-xl border border-[#E5E1D8] object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-[#18221D]">
                      {image.fileName}
                    </p>
                    <p className="font-mono text-[11px] text-[#5B6861]">
                      {formatFileSize(image.compressedBytes)} ·{" "}
                      {MEAL_TYPE_OPTIONS.find((o) => o.value === mealType)
                        ?.label ?? mealType}
                    </p>
                  </div>
                </div>
              )}

              {!completing && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={handleCancelAnalysis}
                    className="rounded-xl border border-[#E5E1D8] bg-white px-4 py-2 text-xs font-semibold text-[#5B6861] transition hover:border-[#CBC5B8] hover:bg-[#F7F5F0] hover:text-[#18221D]"
                  >
                    Analizi İptal Et
                  </button>
                </div>
              )}
            </div>
          ) : !result ? (
            <>
              {/* Gizli Kamera + Galeri Input'ları */}
              <input
                ref={cameraInputRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void handleFileSelected(e.target.files?.[0]);
                }}
              />
              <input
                ref={galleryInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  void handleFileSelected(e.target.files?.[0]);
                }}
              />

              {/* 1. Fotoğraf Seçimi */}
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[#5B6861]">
                  1. Tabak Fotoğrafı
                </label>

                {!image ? (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      setDragging(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragging(false);
                      void handleFileSelected(e.dataTransfer.files?.[0]);
                    }}
                    className={`rounded-2xl border-2 border-dashed p-5 text-center transition ${
                      dragging
                        ? "border-[#0F5132] bg-[#0F5132]/5"
                        : "border-[#D5D0C5] bg-[#FAFAF8]"
                    }`}
                  >
                    {compressing ? (
                      <div className="py-6">
                        <Loader2
                          size={28}
                          className="mx-auto animate-spin text-[#0F5132]"
                        />
                        <p className="mt-3 text-sm font-semibold text-[#18221D]">
                          Fotoğraf optimize ediliyor...
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <button
                            type="button"
                            onClick={() => cameraInputRef.current?.click()}
                            style={{ backgroundColor: accent }}
                            className="flex items-center justify-center gap-2 rounded-xl px-4 py-3.5 text-sm font-semibold text-white shadow-xs transition hover:opacity-95"
                          >
                            <Camera size={17} />
                            Kamerayla Çek
                          </button>
                          <button
                            type="button"
                            onClick={() => galleryInputRef.current?.click()}
                            className="flex items-center justify-center gap-2 rounded-xl border border-[#D5D0C5] bg-white px-4 py-3.5 text-sm font-semibold text-[#18221D] transition hover:border-[#0F5132]/40 hover:bg-[#F7F5F0]"
                          >
                            <ImagePlus size={17} className="text-[#0F5132]" />
                            Galeriden Seç
                          </button>
                        </div>
                        <p className="mt-3 text-[11px] text-[#5B6861]">
                          Veya fotoğrafı buraya sürükleyip bırakın · Otomatik
                          maks. 768px JPEG sıkıştırma
                        </p>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8]">
                    <div className="relative flex max-h-60 items-center justify-center bg-[#18221D]/5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={image.dataUrl}
                        alt="Seçilen yemek fotoğrafı"
                        className="max-h-60 w-full object-contain"
                      />
                      <button
                        type="button"
                        onClick={resetUpload}
                        className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-xl bg-[#18221D]/85 px-2.5 py-1.5 text-xs font-semibold text-white backdrop-blur transition hover:bg-[#18221D]"
                      >
                        <RotateCcw size={12} />
                        Değiştir
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E1D8] bg-white px-4 py-2.5 text-[11px] text-[#5B6861]">
                      <span className="flex items-center gap-1.5 font-medium text-[#18221D]">
                        <FileImage size={13} className="text-[#7D8882]" />
                        <span className="max-w-[180px] truncate">
                          {image.fileName}
                        </span>
                      </span>
                      <span className="font-mono">
                        {formatFileSize(image.originalBytes)} →{" "}
                        <strong className="text-[#0F5132]">
                          {formatFileSize(image.compressedBytes)}
                        </strong>
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Öğün Tipi */}
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[#5B6861]">
                  2. Öğün Tipi
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {MEAL_TYPE_OPTIONS.map((opt) => {
                    const selected = mealType === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setMealType(opt.value)}
                        style={
                          selected
                            ? { backgroundColor: accent, borderColor: accent }
                            : undefined
                        }
                        className={`rounded-xl border py-2.5 text-xs font-semibold transition ${
                          selected
                            ? "text-white shadow-2xs"
                            : "border-[#E5E1D8] bg-white text-[#2F3B34] hover:border-[#CBC5B8] hover:bg-[#F7F5F0]"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Öğün Bağlamı */}
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[#5B6861]">
                  3. Öğün Bağlamı
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {MEAL_CONTEXT_OPTIONS.map((ctx) => {
                    const selected = mealContext === ctx;
                    return (
                      <button
                        key={ctx}
                        type="button"
                        onClick={() => setMealContext(selected ? "" : ctx)}
                        style={
                          selected
                            ? { backgroundColor: accent, borderColor: accent }
                            : undefined
                        }
                        className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                          selected
                            ? "text-white shadow-2xs"
                            : "border-[#E5E1D8] bg-white text-[#2F3B34] hover:border-[#CBC5B8] hover:bg-[#F7F5F0]"
                        }`}
                      >
                        {ctx}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Hata Kartı + Tekrar Dene */}
              {error && (
                <div
                  role="alert"
                  className="rounded-2xl border border-rose-200 bg-rose-50/90 p-4 text-xs text-rose-900"
                >
                  <div className="flex items-start gap-2.5">
                    <ShieldAlert
                      size={16}
                      className="mt-0.5 shrink-0 text-rose-600"
                    />
                    <div className="flex-1 space-y-1.5">
                      <p className="font-semibold text-rose-900">
                        {error.message}
                      </p>
                      {error.details && (
                        <p className="break-words font-mono text-[11px] text-rose-700/90">
                          {error.details}
                        </p>
                      )}
                      {error.canRetry && image && (
                        <div className="pt-1">
                          <button
                            type="button"
                            onClick={() => void handleAnalyze()}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 transition hover:bg-rose-100"
                          >
                            <RefreshCw size={12} />
                            Tekrar Dene
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* CDSS Sınır Notu */}
              <div
                role="note"
                className="flex items-start gap-2 rounded-xl border border-[#E5E1D8] bg-[#F7F5F0] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#5B6861]"
              >
                <ShieldAlert
                  size={14}
                  className="mt-0.5 shrink-0 text-[#7D8882]"
                />
                <span>{MEAL_ESTIMATE_CDSS_DISCLAIMER}</span>
              </div>

              {/* Gönderim Aksiyonları */}
              <div className="flex gap-3 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="flex-1 rounded-xl border border-[#E5E1D8] bg-white py-3 text-sm font-semibold text-[#2F3B34] transition hover:bg-[#F7F5F0]"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={() => void handleAnalyze()}
                  disabled={!image || compressing}
                  style={{ backgroundColor: accent }}
                  className="flex flex-[1.6] items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-xs transition hover:opacity-95 disabled:opacity-55"
                >
                  <Sparkles size={16} />
                  AI ile Analiz Et ve Gönder
                </button>
              </div>
            </>
          ) : (
            /* Analiz Tamamlandı Özeti */
            <div className="space-y-4">
              {result.analysis.allergy_alert && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-2xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-950"
                >
                  <AlertTriangle
                    size={16}
                    className="mt-0.5 shrink-0 text-rose-600"
                  />
                  <div>
                    <p className="font-bold text-rose-900">Alerjen Uyarısı</p>
                    <p className="mt-0.5 leading-relaxed">
                      {result.analysis.allergy_alert}
                    </p>
                  </div>
                </div>
              )}

              {result.analysis.preliminary_comment && (
                <div className="rounded-2xl border border-[#0F5132]/20 bg-[#0F5132]/[0.05] px-4 py-3 text-xs text-[#18221D]">
                  <p className="font-semibold text-[#0F5132]">
                    Kişiselleştirilmiş AI Ön Yorumu
                  </p>
                  <p className="mt-1 leading-relaxed text-[#2F3B34]">
                    {result.analysis.preliminary_comment}
                  </p>
                </div>
              )}

              <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950">
                <Clock
                  size={16}
                  className="mt-0.5 shrink-0 text-amber-700"
                />
                <div>
                  <p className="font-semibold text-amber-950">
                    Öğününüz kaydedildi · Uzman İncelemesi Bekleniyor
                  </p>
                  <p className="mt-0.5 text-amber-900/90">
                    Diyetisyeniniz kontrol edip kalibre ettiğinde kesin değerler
                    ve uzman notu ekranınıza yansıyacaktır.
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-[#18221D]">
                      {result.analysis.dish_name}
                    </h3>
                    <p className="text-xs text-[#5B6861]">
                      {result.analysis.portion_label}
                    </p>
                  </div>
                  {confidenceMeta && (
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${confidenceMeta.badgeClass}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${confidenceMeta.dotClass}`}
                      />
                      {confidenceMeta.label}
                    </span>
                  )}
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                  <div className="rounded-xl border border-[#E5E1D8] bg-white px-2 py-2.5">
                    <div className="font-mono text-sm font-semibold text-[#18221D]">
                      {result.analysis.ai_kcal_min}–{result.analysis.ai_kcal_max}{" "}
                      kcal
                    </div>
                    <div className="mt-0.5 text-[10px] text-[#5B6861]">
                      AI Tahmin Aralığı
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E5E1D8] bg-white py-2.5">
                    <div className="font-mono text-sm font-semibold text-[#18221D]">
                      {Math.round(result.analysis.protein)}g
                    </div>
                    <div className="mt-0.5 text-[10px] text-[#5B6861]">
                      Protein
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E5E1D8] bg-white py-2.5">
                    <div className="font-mono text-sm font-semibold text-[#18221D]">
                      {Math.round(result.analysis.carbs)}g
                    </div>
                    <div className="mt-0.5 text-[10px] text-[#5B6861]">
                      Karb.
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E5E1D8] bg-white py-2.5">
                    <div className="font-mono text-sm font-semibold text-[#18221D]">
                      {Math.round(result.analysis.fat)}g
                    </div>
                    <div className="mt-0.5 text-[10px] text-[#5B6861]">Yağ</div>
                  </div>
                </div>

                {result.few_shot_examples_used > 0 && (
                  <p className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#0F5132]/20 bg-[#0F5132]/8 px-2.5 py-1 text-[11px] font-semibold text-[#0F5132]">
                    <Sparkles size={12} />
                    Kliniğinizin {result.few_shot_examples_used} geçmiş uzman
                    kalibrasyonu ile güçlendirildi
                  </p>
                )}
              </div>

              <div
                role="note"
                className="flex items-start gap-2 rounded-xl border border-[#E5E1D8] bg-[#F7F5F0] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#5B6861]"
              >
                <ShieldAlert
                  size={14}
                  className="mt-0.5 shrink-0 text-[#7D8882]"
                />
                <span>{MEAL_ESTIMATE_CDSS_DISCLAIMER}</span>
              </div>

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={resetUpload}
                  className="flex-1 rounded-xl border border-[#E5E1D8] bg-white py-3 text-sm font-semibold text-[#2F3B34] transition hover:bg-[#F7F5F0]"
                >
                  Başka Öğün Ekle
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  style={{ backgroundColor: accent }}
                  className="flex-1 rounded-xl py-3 text-sm font-semibold text-white shadow-xs transition hover:opacity-95"
                >
                  Portala Dön
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

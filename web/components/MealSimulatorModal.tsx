"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  FileImage,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react";
import {
  getConfidenceBadgeMeta,
  normalizeConfidencePercent,
} from "@/lib/calibration";
import { MEAL_ESTIMATE_CDSS_DISCLAIMER } from "@/lib/micronutrients";
import { supabase } from "@/lib/supabase";
import type {
  AnalyzeMealResponse,
  Client,
  Clinic,
  Meal,
  MealType,
} from "@/lib/types";

type Props = {
  clinic: Clinic;
  client: Client;
  accent: string;
  onClose: () => void;
  onMealAnalyzed: (response: AnalyzeMealResponse) => Promise<void> | void;
  onOpenCalibration: (meal: Meal) => void;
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
  { value: "ara", label: "Ara Öğün" },
];

const ANALYSIS_STAGES = [
  "Görsel optimize ediliyor ve porsiyon yüzeyi taranıyor...",
  "Kliniğin geçmiş uzman kalibrasyonları (few-shot) yükleniyor...",
  "Makro ve 10 klinik mikro besin profili hesaplanıyor...",
  "Kalori güven aralığı ve belirsizlik notu derleniyor...",
] as const;

const ACCEPTED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const MAX_CANVAS_WIDTH = 768;
const JPEG_QUALITY = 0.75;
const MAX_COMPRESSED_BYTES = 3.5 * 1024 * 1024; // 3.5 MB (Vercel ~4.5 MB güvenli tampon)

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
          "Görsel dosyası okunamadı. Lütfen geçerli bir JPEG, PNG veya WebP seçin."
        )
      );
    };
    img.src = objectUrl;
  });
}

/**
 * HTML5 Canvas ile görseli istemci tarafında maksimum 768px genişliğe ölçekler
 * ve ~0.75 kalitede JPEG olarak sıkıştırır (hızlı yükleme ve görsel işleme).
 */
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
    fileName: file.name,
  };
}

export default function MealSimulatorModal({
  clinic,
  client,
  accent,
  onClose,
  onMealAnalyzed,
  onOpenCalibration,
}: Props) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const [mealType, setMealType] = useState<MealType>(getDefaultMealType);
  const [image, setImage] = useState<CompressedImage | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [completing, setCompleting] = useState(false);
  const [error, setError] = useState<{
    message: string;
    details?: string;
    canRetry?: boolean;
  } | null>(null);
  const [result, setResult] = useState<AnalyzeMealResponse | null>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !analyzing) onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [analyzing, onClose]);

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

    if (file.type && !ACCEPTED_MIME_TYPES.has(file.type.toLowerCase())) {
      setError({
        message:
          "Desteklenmeyen dosya formatı. Lütfen JPEG, PNG veya WebP yemek fotoğrafı yükleyin.",
      });
      return;
    }

    setCompressing(true);
    try {
      const compressed = await compressImageWithCanvas(file);
      if (compressed.compressedBytes > MAX_COMPRESSED_BYTES) {
        setError({
          message:
            "Sıkıştırılmış görsel hala çok büyük. Lütfen daha küçük bir yemek fotoğrafı seçin.",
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
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData.session?.access_token;

      if (!accessToken) {
        setError({
          message:
            "Aktif uzman oturumu bulunamadı. Lütfen yeniden giriş yapıp tekrar deneyin.",
          canRetry: false,
        });
        return;
      }

      const response = await fetch("/api/analyze-meal", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          imageBase64: image.base64,
          mimeType: image.mimeType,
          mealType,
          clientId: client.id,
          clinicId: clinic.id,
          saveToDb: true,
        }),
        signal: controller.signal,
      });

      const payload = (await response.json().catch(() => ({}))) as Partial<
        AnalyzeMealResponse & { error?: string; details?: string }
      >;

      if (!response.ok || !payload.analysis) {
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

      const typedResponse = payload as AnalyzeMealResponse;

      // Gerçek yanıt geldiğinde çubuğu yumuşakça %100'e tamamla
      setCompleting(true);
      setProgress(100);
      await Promise.all([
        onMealAnalyzed(typedResponse),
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
          "AI analiz servisine bağlanılamadı. İnternet bağlantınızı ve sunucu durumunu kontrol edin.",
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

  function resetSimulator() {
    abortControllerRef.current?.abort();
    setImage(null);
    setResult(null);
    setError(null);
    setProgress(0);
    setElapsedMs(0);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  const confidencePct = result
    ? normalizeConfidencePercent(result.analysis.ai_confidence_score)
    : null;
  const confidenceMeta =
    confidencePct !== null ? getConfidenceBadgeMeta(confidencePct) : null;
  const activeStageIndex = getStageIndex(progress);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="meal-simulator-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#18221D]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !analyzing) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl border border-[#E5E1D8] bg-white shadow-2xl sm:max-w-xl sm:rounded-3xl">
        {/* Başlık */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-[#E5E1D8] bg-white/95 px-6 py-5 backdrop-blur">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
                style={{ backgroundColor: accent }}
              >
                <Camera size={12} />
                Canlı HITL AI Simülatörü
              </span>
              <span className="rounded-full border border-[#E5E1D8] bg-[#F7F5F0] px-2.5 py-0.5 text-[11px] font-medium text-[#4D5A53]">
                Danışan: {client.full_name}
              </span>
            </div>
            <h2
              id="meal-simulator-title"
              className="font-display mt-2 text-xl font-semibold tracking-tight text-[#18221D]"
            >
              Canlı AI Öğün Analiz Testi
            </h2>
            <p className="mt-0.5 text-xs text-[#5B6861]">
              Bir yemek fotoğrafı yükleyin → Gemini 3.8 Flash + klinik few-shot
              analizi → anında HITL uzman kalibrasyonu.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={analyzing}
            aria-label="Kapat"
            className="rounded-xl p-2 text-[#6B7871] transition hover:bg-[#F7F5F0] hover:text-[#18221D] disabled:opacity-50"
          >
            <X size={20} />
          </button>
        </div>

        <div className="space-y-5 px-6 py-5">
          {analyzing ? (
            /* Psikolojik Aşamalı Klinik Analiz İlerleme Paneli */
            <div className="space-y-5 py-1">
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
                          ? "Klinik Analiz Tamamlandı"
                          : "Klinik Öğün Analizi Sürüyor"}
                      </h3>
                      <p className="text-[11px] text-[#5B6861]">
                        Gemini 3.8 Flash · {clinic.name} few-shot bağlamı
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

                {/* Akıcı Asimptotik İlerleme Çubuğu */}
                <div
                  role="progressbar"
                  aria-valuenow={Math.round(progress)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Klinik analiz ilerleme durumu"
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

                {/* 4 Aşamalı Canlı Adım Göstergesi */}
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

                {/* Sakinleştirici Süre Bilgisi & İsteğe Bağlı Manuel İptal */}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E1D8] pt-3 text-[11px] text-[#5B6861]">
                  <span>
                    {elapsedMs >= 15_000
                      ? "Detaylı görsel ve 10 mikro besin analizi sürüyor, tamamlandığında sonuç otomatik açılacak..."
                      : "Görsel tabak analizi genellikle 6–15 saniye sürer"}
                  </span>
                </div>
              </div>

              {image && (
                <div className="flex items-center gap-3 rounded-2xl border border-[#E5E1D8] bg-white px-3.5 py-2.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={image.dataUrl}
                    alt="Analiz edilen öğün"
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
              {/* Fotoğraf Yükleme / Sürükle-Bırak Alanı */}
              <div>
                <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[#5B6861]">
                  1. Yemek Fotoğrafı (JPEG / PNG / WebP)
                </label>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    void handleFileSelected(e.target.files?.[0]);
                  }}
                />

                {!image ? (
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        fileInputRef.current?.click();
                      }
                    }}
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
                    className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition ${
                      dragging
                        ? "border-[#0F5132] bg-[#0F5132]/5"
                        : "border-[#D5D0C5] bg-[#FAFAF8] hover:border-[#0F5132]/50 hover:bg-[#F7F5F0]"
                    }`}
                  >
                    {compressing ? (
                      <>
                        <Loader2
                          size={28}
                          className="animate-spin text-[#0F5132]"
                        />
                        <p className="mt-3 text-sm font-semibold text-[#18221D]">
                          Görsel istemci tarafında optimize ediliyor...
                        </p>
                      </>
                    ) : (
                      <>
                        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-[#4D5A53] shadow-2xs ring-1 ring-[#E5E1D8]">
                          <UploadCloud size={22} />
                        </div>
                        <p className="mt-3 text-sm font-semibold text-[#18221D]">
                          Fotoğrafı buraya sürükleyip bırakın veya tıklayın
                        </p>
                        <p className="mt-1 text-xs text-[#5B6861]">
                          JPEG, PNG veya WebP · Otomatik maks. 768px JPEG
                          sıkıştırma
                        </p>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="overflow-hidden rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8]">
                    <div className="relative flex max-h-64 items-center justify-center bg-[#18221D]/5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={image.dataUrl}
                        alt="Yüklenen yemek önizlemesi"
                        className="max-h-64 w-full object-contain"
                      />
                      <button
                        type="button"
                        onClick={resetSimulator}
                        className="absolute right-3 top-3 inline-flex items-center gap-1 rounded-xl bg-[#18221D]/85 px-2.5 py-1.5 text-xs font-semibold text-white backdrop-blur transition hover:bg-[#18221D]"
                      >
                        <RotateCcw size={12} />
                        Değiştir
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E1D8] bg-white px-4 py-2.5 text-[11px] text-[#5B6861]">
                      <span className="flex items-center gap-1.5 font-medium text-[#18221D]">
                        <FileImage size={13} className="text-[#7D8882]" />
                        <span className="max-w-[200px] truncate">
                          {image.fileName}
                        </span>
                      </span>
                      <span className="font-mono text-[#5B6861]">
                        {formatFileSize(image.originalBytes)} →{" "}
                        <strong className="text-[#0F5132]">
                          {formatFileSize(image.compressedBytes)}
                        </strong>{" "}
                        ({image.width}×{image.height} · JPEG)
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Öğün Tipi Seçici */}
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

              {/* CDSS Sınır Bilgisi */}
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
                  className="flex-1 rounded-xl border border-[#E5E1D8] bg-white py-2.5 text-sm font-semibold text-[#2F3B34] transition hover:bg-[#F7F5F0]"
                >
                  Vazgeç
                </button>
                <button
                  type="button"
                  onClick={() => void handleAnalyze()}
                  disabled={!image || compressing}
                  style={{ backgroundColor: accent }}
                  className="flex flex-[1.5] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:opacity-95 disabled:opacity-55"
                >
                  <Sparkles size={16} />
                  AI ile Analiz Et ve Kaydet
                </button>
              </div>
            </>
          ) : (
            /* Analiz Sonucu Şeffaf HITL Özeti */
            <div className="space-y-4">
              {/* Few-Shot Güçlendirme Rozeti */}
              <div className="flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
                <CheckCircle2
                  size={17}
                  className="mt-0.5 shrink-0 text-[#0F5132]"
                />
                <div>
                  <p className="text-xs font-bold text-[#0F5132]">
                    Bu analiz kliniğin {result.few_shot_examples_used} geçmiş
                    uzman kalibrasyonu (few-shot) ile güçlendirildi
                  </p>
                  <p className="mt-0.5 text-[11px] text-emerald-900/80">
                    Öğün, danışanın geçmişine{" "}
                    <strong>Uzman Onayı Bekliyor</strong> durumunda eklendi ve
                    10 mikro besin halkasına yansıtıldı.
                  </p>
                </div>
              </div>

              {/* Yemek Özeti & AI Kalori Aralığı */}
              <div className="rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                      Uzman Onayı Bekliyor
                    </span>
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
                  <span className="text-xs font-medium text-[#5B6861]">
                    {MEAL_TYPE_OPTIONS.find((o) => o.value === mealType)?.label}
                  </span>
                </div>

                <h3 className="font-display mt-3 text-lg font-semibold text-[#18221D]">
                  {result.analysis.dish_name}
                </h3>
                <p className="text-xs text-[#5B6861]">
                  {result.analysis.portion_label}
                </p>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-xl border border-[#E5E1D8] bg-white px-2.5 py-2 text-center">
                    <div className="font-mono text-sm font-semibold text-[#18221D]">
                      {Math.round(result.analysis.ai_kcal_min)}–
                      {Math.round(result.analysis.ai_kcal_max)} kcal
                    </div>
                    <div className="text-[10px] font-medium text-[#5B6861]">
                      AI Aralığı (Orta:{" "}
                      <span className="font-mono">{result.total_calories}</span>)
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E5E1D8] bg-white px-2.5 py-2 text-center">
                    <div className="font-mono text-sm font-semibold text-[#18221D]">
                      {Math.round(result.analysis.protein)}g
                    </div>
                    <div className="text-[10px] font-medium text-[#5B6861]">
                      Protein
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E5E1D8] bg-white px-2.5 py-2 text-center">
                    <div className="font-mono text-sm font-semibold text-[#18221D]">
                      {Math.round(result.analysis.carbs)}g
                    </div>
                    <div className="text-[10px] font-medium text-[#5B6861]">
                      Karbonhidrat
                    </div>
                  </div>
                  <div className="rounded-xl border border-[#E5E1D8] bg-white px-2.5 py-2 text-center">
                    <div className="font-mono text-sm font-semibold text-[#18221D]">
                      {Math.round(result.analysis.fat)}g
                    </div>
                    <div className="text-[10px] font-medium text-[#5B6861]">
                      Yağ
                    </div>
                  </div>
                </div>

                {/* Belirsizlik Nedeni */}
                {result.analysis.ai_uncertainty_reason && (
                  <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/80 px-3 py-2.5 text-xs text-amber-900">
                    <AlertTriangle
                      size={14}
                      className="mt-0.5 shrink-0 text-amber-600"
                    />
                    <div>
                      <span className="font-semibold">Belirsizlik Nedeni: </span>
                      <span>{result.analysis.ai_uncertainty_reason}</span>
                    </div>
                  </div>
                )}

                {result.analysis.clinical_notes && (
                  <p className="mt-2.5 text-xs italic text-[#4D5A53]">
                    “{result.analysis.clinical_notes}”
                  </p>
                )}
              </div>

              {/* Görünür CDSS Sınır Uyarısı */}
              <div
                role="note"
                className="flex items-start gap-2 rounded-xl border border-[#18221D] bg-[#18221D] px-3.5 py-3 text-[11px] leading-relaxed text-[#E5E1D8]"
              >
                <ShieldAlert
                  size={15}
                  className="mt-0.5 shrink-0 text-amber-300"
                />
                <span>
                  <strong className="font-semibold text-white">
                    CDSS Klinik Sınır Uyarısı:{" "}
                  </strong>
                  {MEAL_ESTIMATE_CDSS_DISCLAIMER}
                </span>
              </div>

              {/* Sonuç Aksiyonları: Doğrudan Uzman Kalibrasyonuna Geçiş */}
              <div className="flex flex-wrap gap-3 pt-1">
                <button
                  type="button"
                  onClick={resetSimulator}
                  className="flex-1 rounded-xl border border-[#E5E1D8] bg-white px-3 py-2.5 text-sm font-semibold text-[#2F3B34] transition hover:bg-[#F7F5F0]"
                >
                  Yeni Fotoğraf Test Et
                </button>
                {result.saved_meal ? (
                  <button
                    type="button"
                    onClick={() => onOpenCalibration(result.saved_meal!)}
                    style={{ backgroundColor: accent }}
                    className="flex flex-[1.6] items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:opacity-95"
                  >
                    <SlidersHorizontal size={16} />
                    Şimdi Uzman Olarak Kalibre Et
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex-1 rounded-xl bg-[#18221D] px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-90"
                  >
                    Panele Dön
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

"use client";

import {
  Activity,
  CheckCircle2,
  ClipboardList,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { ClinicCalibrationMetrics } from "@/lib/types";

type Props = {
  metrics: ClinicCalibrationMetrics;
  loading: boolean;
  accent: string;
  onOpenKvkkAudit?: () => void;
};

export default function CalibrationSummaryBand({
  metrics,
  loading,
  accent,
  onOpenKvkkAudit,
}: Props) {
  const {
    avgDeltaPercent,
    avgSignedDeltaPercent,
    avgMaeKcal,
    calibratedCount,
    pendingReviewCount,
    sampleSize,
  } = metrics;

  const deltaTone =
    avgDeltaPercent === null
      ? {
          badge: "bg-slate-100 text-slate-600 border-slate-200",
          value: "text-slate-900",
          label: "Veri bekleniyor",
        }
      : avgDeltaPercent <= 10
        ? {
            badge: "bg-emerald-50 text-emerald-700 border-emerald-200",
            value: "text-emerald-700",
            label: "Yüksek uyum",
          }
        : avgDeltaPercent <= 20
          ? {
              badge: "bg-amber-50 text-amber-800 border-amber-200",
              value: "text-amber-700",
              label: "Orta sapma",
            }
          : {
              badge: "bg-rose-50 text-rose-700 border-rose-200",
              value: "text-rose-700",
              label: "Kalibrasyon gerekli",
            };

  const biasSummary =
    avgSignedDeltaPercent === null
      ? null
      : avgSignedDeltaPercent > 0.5
        ? `Uzman ort. +%${avgSignedDeltaPercent.toFixed(1)} yukarı revize etti`
        : avgSignedDeltaPercent < -0.5
          ? `Uzman ort. %${avgSignedDeltaPercent.toFixed(1)} aşağı revize etti`
          : "AI tahminleri klinik ortalamasıyla dengeli";

  return (
    <section
      aria-label="Klinik AI Kalibrasyon Özeti"
      className="mx-auto max-w-6xl px-6 pt-6"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="inline-flex h-2 w-2 rounded-full"
            style={{ backgroundColor: accent }}
          />
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[#5B6861]">
            Klinik AI Kalibrasyon Özeti · HITL Karar Destek
          </h2>
        </div>
        <div className="flex items-center gap-2 text-xs text-[#5B6861]">
          {loading && (
            <span className="inline-flex items-center gap-1.5 text-[#7D8882]">
              <RefreshCw size={12} className="animate-spin" />
              Güncelleniyor...
            </span>
          )}
          {onOpenKvkkAudit ? (
            <button
              type="button"
              onClick={onOpenKvkkAudit}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#0F5132]/25 bg-white px-3.5 py-1.5 text-[11px] font-semibold text-[#18221D] shadow-2xs transition hover:border-[#0F5132]/45 hover:bg-[#0F5132]/6 hover:text-[#0F5132]"
            >
              <ShieldCheck size={13} className="text-[#0F5132]" />
              KVKK &amp; İzolasyon Denetimi
            </button>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-[#E5E1D8] bg-white px-2.5 py-0.5 text-[11px] font-medium text-[#5B6861]">
              <ShieldCheck size={12} className="text-[#0F5132]" />
              PII&apos;sız Anonim Kalibrasyon
            </span>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {/* Kart 1: Ortalama AI Sapma Oranı (MAE / Delta %) */}
        <article className="relative overflow-hidden rounded-2xl border border-[#E5E1D8] bg-white p-5 shadow-2xs transition hover:border-[#D0CABE]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F7F5F0] text-[#18221D]">
                <Activity size={19} />
              </div>
              <div>
                <p className="text-xs font-semibold text-[#3E4C45]">
                  Ortalama AI Sapma Oranı
                </p>
                <p className="text-[11px] text-[#7D8882]">MAE / Delta %</p>
              </div>
            </div>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${deltaTone.badge}`}
            >
              {deltaTone.label}
            </span>
          </div>

          <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span
              className={`font-mono text-2xl font-semibold tracking-tight ${deltaTone.value}`}
            >
              {avgDeltaPercent !== null ? `%${avgDeltaPercent.toFixed(1)}` : "—"}
            </span>
            {avgMaeKcal !== null && (
              <span className="rounded-lg bg-[#F7F5F0] px-2 py-0.5 font-mono text-xs font-semibold text-[#2F3B34]">
                MAE ±{avgMaeKcal} kcal
              </span>
            )}
          </div>

          <p className="mt-2 text-xs text-[#5B6861]">
            {biasSummary
              ? `${biasSummary} (${sampleSize} kayıt)`
              : "İlk uzman kalibrasyonu sonrası sapma metrikleri oluşur."}
          </p>
        </article>

        {/* Kart 2: Kalibre Edilmiş Öğün Sayısı */}
        <article className="relative overflow-hidden rounded-2xl border border-[#E5E1D8] bg-white p-5 shadow-2xs transition hover:border-[#D0CABE]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0F5132]/10 text-[#0F5132]">
                <CheckCircle2 size={19} />
              </div>
              <div>
                <p className="text-xs font-semibold text-[#3E4C45]">
                  Kalibre Edilmiş Öğün
                </p>
                <p className="text-[11px] text-[#7D8882]">
                  Kliniğe özel few-shot havuzu
                </p>
              </div>
            </div>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F5132]">
              {calibratedCount > 0 ? "Few-Shot Aktif" : "Hazır"}
            </span>
          </div>

          <div className="mt-4 flex items-baseline gap-2">
            <span className="font-mono text-2xl font-semibold tracking-tight text-[#18221D]">
              {calibratedCount}
            </span>
            <span className="text-xs font-medium text-[#5B6861]">öğün</span>
          </div>

          <p className="mt-2 text-xs text-[#5B6861]">
            Son 5 anonim düzeltme yeni Gemini analizlerine otomatik bağlam olarak
            eklenir.
          </p>
        </article>

        {/* Kart 3: Uzman Onayı Bekleyen Öğün */}
        <article className="relative overflow-hidden rounded-2xl border border-[#E5E1D8] bg-white p-5 shadow-2xs transition hover:border-[#D0CABE] sm:col-span-2 lg:col-span-1">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                  pendingReviewCount > 0
                    ? "bg-amber-50 text-amber-700"
                    : "bg-[#F7F5F0] text-[#4D5A53]"
                }`}
              >
                <ClipboardList size={19} />
              </div>
              <div>
                <p className="text-xs font-semibold text-[#3E4C45]">
                  Uzman Onayı Bekleyen
                </p>
                <p className="text-[11px] text-[#7D8882]">
                  Tüm klinik danışanları
                </p>
              </div>
            </div>
            <span
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                pendingReviewCount > 0
                  ? "border-amber-200 bg-amber-50 text-amber-800"
                  : "border-emerald-200 bg-emerald-50 text-[#0F5132]"
              }`}
            >
              {pendingReviewCount > 0 ? "İnceleme Gerekli" : "Tümü Güncel"}
            </span>
          </div>

          <div className="mt-4 flex items-baseline gap-2">
            <span
              className={`font-mono text-2xl font-semibold tracking-tight ${
                pendingReviewCount > 0 ? "text-amber-700" : "text-[#18221D]"
              }`}
            >
              {pendingReviewCount}
            </span>
            <span className="text-xs font-medium text-[#5B6861]">
              bekleyen öğün
            </span>
          </div>

          <p className="mt-2 text-xs text-[#5B6861]">
            {pendingReviewCount > 0
              ? "Öğün kartlarındaki Onayla / Kalibre Et aksiyonuyla kesinleştirin."
              : "Onay bekleyen yeni yapay zeka öğün tahmini bulunmuyor."}
          </p>
        </article>
      </div>
    </section>
  );
}

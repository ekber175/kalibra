"use client";

import { useEffect } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FlaskConical,
  Leaf,
  ShieldAlert,
  Target,
  X,
} from "lucide-react";
import {
  MICRONUTRIENT_EDUCATION,
  type MicronutrientKey,
  type MicronutrientUnit,
} from "@/lib/micronutrients";

export const EXACT_CLINICAL_BOUNDARY_NOTE =
  "Bu oran öğün tahminine dayanan tahmini besin alımıdır ve sistem tıbbi tanı koymaz; gerçek eksiklik tanısı ve takviye kararları yalnızca hekim/diyetisyen değerlendirmesi ve kan tahlili (biyokimya) ile verilir.";

type Props = {
  nutrientKey: MicronutrientKey;
  intake: number;
  target: number;
  percent: number;
  dayLabel: string;
  usedDefaultProfile: boolean;
  ringColor: string;
  onClose: () => void;
};

function formatAmount(value: number, unit: MicronutrientUnit): string {
  if (unit === "g" || unit === "mcg") {
    if (value < 25 && !Number.isInteger(value)) {
      return value.toFixed(1);
    }
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }
  return value < 25 && !Number.isInteger(value)
    ? value.toFixed(1)
    : String(Math.round(value));
}

function getStatusPill(
  percent: number,
  isUpperLimit?: boolean
): { label: string; className: string } {
  if (isUpperLimit) {
    if (percent > 100) {
      return {
        label: "Üst Sınır Aşıldı",
        className: "bg-rose-100 text-rose-800",
      };
    }
    if (percent >= 80) {
      return {
        label: "Üst Sınıra Yakın",
        className: "bg-amber-100 text-amber-800",
      };
    }
    return {
      label: "Üst Sınır Altında (Dengeli)",
      className: "bg-emerald-100 text-emerald-800",
    };
  }

  if (percent >= 80) {
    return {
      label: "Hedefe Yakın",
      className: "bg-emerald-100 text-emerald-800",
    };
  }
  if (percent >= 50) {
    return {
      label: "Kısmi Katkı",
      className: "bg-amber-100 text-amber-800",
    };
  }
  return {
    label: "Düşük Tahmini Alım",
    className: "bg-rose-100 text-rose-800",
  };
}

export default function MicronutrientModal({
  nutrientKey,
  intake,
  target,
  percent,
  dayLabel,
  usedDefaultProfile,
  ringColor,
  onClose,
}: Props) {
  const education = MICRONUTRIENT_EDUCATION[nutrientKey];
  const isUpperLimit = Boolean(education.isUpperLimit);
  const clampedBar = Math.min(100, Math.max(0, percent));

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const formattedIntake = formatAmount(intake, education.unit);
  const formattedTarget = formatAmount(target, education.unit);
  const statusPill = getStatusPill(percent, isUpperLimit);
  const categoryLabel =
    education.category === "minerals" ? "Mineral" : "Vitamin & Lif";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="micronutrient-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl border border-[#E5E1D8] bg-white shadow-2xl sm:max-w-lg sm:rounded-3xl">
        {/* Başlık */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-[#E5E1D8] bg-white/95 px-6 py-5 backdrop-blur">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
                style={{ backgroundColor: ringColor }}
              >
                {categoryLabel}
              </span>
              <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                {dayLabel}
              </span>
              {isUpperLimit && (
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                  Üst Sınır Takibi
                </span>
              )}
            </div>
            <h2
              id="micronutrient-modal-title"
              className="font-display mt-2 text-xl font-semibold tracking-tight text-[#18221D]"
            >
              {education.label} · Klinik Bilgi Kartı
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
              {education.shortDescription}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={20} />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          {/* BLOK 1: Mevcut Tahmini Oran ve Günlük Hedef */}
          <section className="rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-slate-600">
                <Target size={14} style={{ color: ringColor }} />
                {isUpperLimit
                  ? "Mevcut Tahmini Oran ve Günlük Üst Sınır"
                  : "Mevcut Tahmini Oran ve Günlük Hedef"}
              </h3>
              <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200">
                {isUpperLimit
                  ? "WHO / CDRR Limiti"
                  : usedDefaultProfile
                    ? "Yetişkin Referans RDA"
                    : "Antropometrik RDA"}
              </span>
            </div>

            <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-mono text-2xl font-semibold text-[#18221D]">
                %{percent}{" "}
                <span className="text-sm font-medium text-[#5B6861]">
                  — {formattedIntake} / {isUpperLimit ? "≤ " : ""}
                  {formattedTarget} {education.unit}
                </span>
              </p>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${statusPill.className}`}
              >
                {statusPill.label}
              </span>
            </div>

            <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
              <div
                className="h-full rounded-full transition-all duration-700 ease-out"
                style={{
                  width: `${clampedBar}%`,
                  backgroundColor: ringColor,
                }}
              />
            </div>
          </section>

          {/* BLOK 2: Yetersiz / Dengesiz Alım Süreklilik Gösterirse Olası Etkiler */}
          <section className="rounded-2xl border border-amber-200/80 bg-amber-50/60 p-4">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-amber-900">
              <AlertCircle size={15} className="text-amber-600" />
              {isUpperLimit
                ? "Yüksek / Dengesiz Alım Süreklilik Gösterirse Olası Etkiler"
                : "Yetersiz / Dengesiz Alım Süreklilik Gösterirse Olası Etkiler"}
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-amber-950/90">
              {education.lowIntakeInfo}
            </p>
          </section>

          {/* BLOK 3: Hedef Düzeyde Desteklediği Fizyolojik İşlevler */}
          <section className="rounded-2xl border border-emerald-200/80 bg-emerald-50/50 p-4">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-900">
              <CheckCircle2 size={15} className="text-emerald-600" />
              Hedef Düzeyde Desteklediği Fizyolojik İşlevler
            </h3>
            <p className="mt-2 text-sm leading-relaxed text-emerald-950/90">
              {education.optimalIntakeInfo}
            </p>

            <div className="mt-3 border-t border-emerald-200/60 pt-3">
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
                <Leaf size={12} />
                {isUpperLimit
                  ? "Dikkat Edilecek Kaynaklar & Denge Yaklaşımı"
                  : "Kanıta Dayalı Doğal Besin Kaynakları"}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {education.foodSources.map((src) => (
                  <span
                    key={src}
                    className="rounded-lg border border-emerald-200 bg-white px-2.5 py-1 text-xs font-medium text-emerald-900"
                  >
                    {src}
                  </span>
                ))}
              </div>
            </div>
          </section>

          {/* BELİRGİN KLİNİK SINIR NOTU (CDSS & BİYOKİMYA / HEKİM DEĞERLENDİRMESİ) */}
          <section
            role="note"
            className="rounded-2xl border-2 border-[#18221D] bg-[#18221D] p-4 text-white"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
                <ShieldAlert size={18} />
              </div>
              <div className="space-y-1.5">
                <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-amber-300">
                  <FlaskConical size={13} />
                  Biyokimya &amp; Hekim Değerlendirmesi Sınır Notu (CDSS)
                </p>
                <p className="text-sm font-semibold leading-snug text-white">
                  {EXACT_CLINICAL_BOUNDARY_NOTE}
                </p>
                {education.biochemistryNote && (
                  <p className="text-xs leading-relaxed text-slate-300">
                    {education.biochemistryNote}
                  </p>
                )}
              </div>
            </div>
          </section>
        </div>

        <div className="border-t border-slate-100 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-xl bg-[#18221D] py-2.5 text-sm font-semibold text-white transition hover:bg-[#27362F]"
          >
            Kapat
          </button>
        </div>
      </div>
    </div>
  );
}

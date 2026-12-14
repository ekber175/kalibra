"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  Scale,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import {
  calculateDeltaPercent,
  calibrateMealViaRpc,
  getAiMidpointKcal,
  getConfidenceBadgeMeta,
  getEffectiveMealKcal,
  getEffectiveMealMacros,
  getReviewStatusMeta,
  normalizeConfidencePercent,
} from "@/lib/calibration";
import type { Meal } from "@/lib/types";
import { MEAL_ESTIMATE_CDSS_DISCLAIMER } from "@/lib/micronutrients";
import { CLINICIAN_NOTE_TEMPLATES } from "@/lib/personalization";

function asText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

type Props = {
  meal: Meal;
  accent: string;
  onClose: () => void;
  onCalibrated: (updatedMeal: Meal) => Promise<void> | void;
};

export default function CalibrationModal({
  meal,
  accent,
  onClose,
  onCalibrated,
}: Props) {
  const aiMid = getAiMidpointKcal(meal);
  const statusMeta = getReviewStatusMeta(meal.review_status);
  const initialKcal =
    statusMeta.status === "pending_review" && aiMid !== null
      ? aiMid
      : getEffectiveMealKcal(meal);

  const initialMacros = getEffectiveMealMacros(meal);
  const [clinicianKcal, setClinicianKcal] = useState<string>(
    String(initialKcal)
  );
  const [protein, setProtein] = useState<string>(String(initialMacros.protein));
  const [carbs, setCarbs] = useState<string>(String(initialMacros.carbs));
  const [fat, setFat] = useState<string>(String(initialMacros.fat));
  const [note, setNote] = useState<string>(
    asText(meal.clinician_note) ?? asText(meal.ai_analysis_raw?.clinician_note) ?? ""
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, saving]);

  const parsedKcal =
    clinicianKcal.trim() === "" ? Number.NaN : Number(clinicianKcal);
  const validKcal = Number.isFinite(parsedKcal) && parsedKcal >= 0;
  const liveDeltaPct =
    validKcal && aiMid !== null
      ? calculateDeltaPercent(aiMid, Math.round(parsedKcal))
      : null;
  const liveDeltaKcal =
    validKcal && aiMid !== null ? Math.round(parsedKcal) - aiMid : null;

  const hasRange =
    typeof meal.ai_kcal_min === "number" &&
    typeof meal.ai_kcal_max === "number" &&
    Number.isFinite(meal.ai_kcal_min) &&
    Number.isFinite(meal.ai_kcal_max);

  const confidencePct = normalizeConfidencePercent(meal.ai_confidence_score);
  const confidenceMeta =
    confidencePct !== null ? getConfidenceBadgeMeta(confidencePct) : null;

  const dishName = asText(meal.ai_analysis_raw?.dish_name) ?? "Öğün";
  const portion =
    asText(meal.ai_analysis_raw?.portion_label) ??
    asText(meal.ai_analysis_raw?.portion_estimate);
  const uncertaintyReason = asText(meal.ai_uncertainty_reason);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parseNonEmptyInt = (raw: string): number => {
      if (raw.trim() === "") return Number.NaN;
      const n = Number(raw);
      return Number.isFinite(n) ? Math.round(n) : Number.NaN;
    };

    const kcalNum = parseNonEmptyInt(clinicianKcal);
    const proteinNum = parseNonEmptyInt(protein);
    const carbsNum = parseNonEmptyInt(carbs);
    const fatNum = parseNonEmptyInt(fat);

    if (!Number.isFinite(kcalNum) || kcalNum < 0 || kcalNum > 10000) {
      setError("Klinik kalori (kcal) için 0–10000 arası geçerli bir tam sayı girin.");
      return;
    }
    if (
      !Number.isFinite(proteinNum) ||
      proteinNum < 0 ||
      !Number.isFinite(carbsNum) ||
      carbsNum < 0 ||
      !Number.isFinite(fatNum) ||
      fatNum < 0
    ) {
      setError("Makro besin değerleri 0 veya pozitif tam sayı olmalıdır.");
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const result = await calibrateMealViaRpc({
        meal,
        clinicianKcal: kcalNum,
        protein: proteinNum,
        carbs: carbsNum,
        fat: fatNum,
        note,
        dishCategory: dishName,
        portionLabel: portion ?? "1 standart porsiyon",
      });

      if (!result.ok) {
        setError(result.error);
        return;
      }

      await onCalibrated(result.updatedMeal);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Bilinmeyen hata";
      setError(`Kalibrasyon kaydedilemedi: ${message}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="calibration-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl border border-[#E5E1D8] bg-white shadow-2xl sm:max-w-lg sm:rounded-3xl">
        {/* Başlık */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-[#E5E1D8] bg-white/95 px-6 py-5 backdrop-blur">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}
              >
                {statusMeta.label}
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
            <h2
              id="calibration-modal-title"
              className="font-display mt-2 text-xl font-semibold tracking-tight text-[#18221D]"
            >
              Klinik Öğün Onayı &amp; Kalibrasyon
            </h2>
            <p className="text-sm text-slate-500">
              {dishName}
              {portion ? ` · ${portion}` : ""}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Kapat"
            className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          >
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 px-6 py-5">
          {/* AI Tahmin Özeti */}
          <div className="rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <Sparkles size={14} style={{ color: accent }} />
                Yapay Zeka İlk Tahmini
              </div>
              {aiMid !== null && (
                <button
                  type="button"
                  onClick={() => setClinicianKcal(String(aiMid))}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50"
                >
                  AI Orta Değerini Al ({aiMid} kcal)
                </button>
              )}
            </div>

            <div className="mt-2.5 flex flex-wrap items-baseline gap-3">
              <span className="font-mono text-lg font-semibold text-[#18221D]">
                {hasRange
                  ? `${Math.round(meal.ai_kcal_min!)}–${Math.round(meal.ai_kcal_max!)} kcal`
                  : `${aiMid ?? 0} kcal`}
              </span>
              {hasRange && aiMid !== null && (
                <span className="font-mono text-xs font-medium text-[#5B6861]">
                  (Orta değer: {aiMid} kcal)
                </span>
              )}
            </div>

            {uncertaintyReason && (
              <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                <AlertTriangle
                  size={14}
                  className="mt-0.5 shrink-0 text-amber-600"
                />
                <span>{uncertaintyReason}</span>
              </div>
            )}
          </div>

          {/* Canlı Sapma (Delta %) Önizleme */}
          {liveDeltaPct !== null && liveDeltaKcal !== null && (
            <div
              className={`flex items-center justify-between rounded-2xl border px-4 py-3 text-xs ${
                Math.abs(liveDeltaPct) === 0
                  ? "border-emerald-200 bg-emerald-50/70 text-emerald-800"
                  : Math.abs(liveDeltaPct) <= 15
                    ? "border-sky-200 bg-sky-50/70 text-sky-900"
                    : "border-amber-200 bg-amber-50/70 text-amber-900"
              }`}
            >
              <span className="flex items-center gap-2 font-medium">
                <Scale size={15} />
                {liveDeltaKcal === 0
                  ? "Doğrudan Onay (Sapma Yok)"
                  : "Klinik Kalibrasyon Sapması (Delta %)"}
              </span>
              <span className="font-mono font-bold">
                {liveDeltaKcal === 0
                  ? "%0.0 (0 kcal)"
                  : `${liveDeltaPct > 0 ? "+" : ""}%${liveDeltaPct.toFixed(1)} (${
                      liveDeltaKcal > 0 ? "+" : ""
                    }${liveDeltaKcal} kcal)`}
              </span>
            </div>
          )}

          {/* Uzman Giriş Alanları */}
          <div>
            <label className="block text-sm font-semibold text-slate-800">
              Uzman Klinik Kalorisi (clinician_kcal)
              <div className="relative mt-1.5">
                <input
                  type="number"
                  min={0}
                  max={10000}
                  step={1}
                  required
                  value={clinicianKcal}
                  onChange={(e) => setClinicianKcal(e.target.value)}
                  className="w-full rounded-xl border border-[#D5D0C5] bg-white px-4 py-3 pr-16 font-mono text-base font-semibold text-[#18221D] outline-none transition focus:border-[#0F5132] focus:ring-2 focus:ring-[#0F5132]/12"
                />
                <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
                  kcal
                </span>
              </div>
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="text-xs font-semibold text-slate-700">
              Protein (g)
              <input
                type="number"
                min={0}
                max={1000}
                step={1}
                required
                value={protein}
                onChange={(e) => setProtein(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#E5E1D8] px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition focus:border-[#0F5132]"
              />
            </label>
            <label className="text-xs font-semibold text-slate-700">
              Karbonhidrat (g)
              <input
                type="number"
                min={0}
                max={1500}
                step={1}
                required
                value={carbs}
                onChange={(e) => setCarbs(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#E5E1D8] px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition focus:border-[#0F5132]"
              />
            </label>
            <label className="text-xs font-semibold text-slate-700">
              Yağ (g)
              <input
                type="number"
                min={0}
                max={1000}
                step={1}
                required
                value={fat}
                onChange={(e) => setFat(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#E5E1D8] px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition focus:border-[#0F5132]"
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <label
                htmlFor="clinician-calibration-note"
                className="text-xs font-semibold text-slate-700"
              >
                Kısa Klinik Kalibrasyon Notu (Opsiyonel · PII Yazmayın)
              </label>
              <span className="text-[10px] font-medium text-[#6B7871]">
                Hızlı şablon ekle
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {CLINICIAN_NOTE_TEMPLATES.map((tpl) => {
                const alreadyAdded = note
                  .toLocaleLowerCase("tr-TR")
                  .includes(tpl.toLocaleLowerCase("tr-TR"));
                return (
                  <button
                    key={tpl}
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      if (alreadyAdded) return;
                      setNote((prev) => {
                        const trimmed = prev.trim();
                        if (!trimmed) return tpl;
                        const sep = trimmed.endsWith(".") ? " " : ". ";
                        return `${trimmed}${sep}${tpl}`.slice(0, 280);
                      });
                    }}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                      alreadyAdded
                        ? "border-[#0F5132]/30 bg-[#0F5132]/10 text-[#0F5132]"
                        : "border-[#E5E1D8] bg-[#FAFAF8] text-[#3E4C45] hover:border-[#0F5132]/40 hover:bg-[#F7F5F0]"
                    }`}
                  >
                    + {tpl}
                  </button>
                );
              })}
            </div>

            <textarea
              id="clinician-calibration-note"
              rows={2}
              maxLength={280}
              placeholder="Örn: Zeytinyağı porsiyonu 1.5 YK olarak değerlendirildi, pilav 4 YK."
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full resize-none rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm font-normal text-slate-800 outline-none transition focus:border-slate-900"
            />
          </div>

          {/* KVKK & CDSS Uyarısı */}
          <div
            role="note"
            className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-600"
          >
            <Info size={14} className="mt-0.5 shrink-0 text-slate-400" />
            <span>
              Bu işlem <code className="font-mono">calibrate_meal</code> RPC&apos;si
              ile kliniğin anonim kalibrasyon geçmişine (PII olmadan; e-posta,
              telefon ve kimlik no notlardan otomatik maskelenir) işlenir.{" "}
              <strong className="font-semibold text-slate-800">
                {MEAL_ESTIMATE_CDSS_DISCLAIMER}
              </strong>
            </span>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
              <ShieldAlert size={15} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Aksiyon Butonları */}
          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="flex-1 rounded-xl border border-slate-200 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={saving}
              style={{ backgroundColor: accent }}
              className="flex flex-1 items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
            >
              {saving ? (
                <Loader2 className="animate-spin" size={16} />
              ) : (
                <CheckCircle2 size={16} />
              )}
              {liveDeltaKcal === 0 ? "Tahmini Onayla" : "Kalibrasyonu Kaydet"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

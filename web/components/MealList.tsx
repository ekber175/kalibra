"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  calculateDeltaPercent,
  formatDayLabel,
  getAiMidpointKcal,
  getConfidenceBadgeMeta,
  getEffectiveMealKcal,
  getEffectiveMealMacros,
  getMealDayIsoKey,
  getReviewStatusMeta,
  normalizeConfidencePercent,
} from "@/lib/calibration";
import type { Meal } from "@/lib/types";
import { MEAL_ESTIMATE_CDSS_DISCLAIMER } from "@/lib/micronutrients";

/** Eski kayıtlarda jsonb alanları string dışı tip taşıyabilir; güvenli metin. */
function asText(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

function CdssDisclaimer() {
  return (
    <p
      role="note"
      className="flex items-start justify-center gap-1.5 rounded-xl border border-[#E5E1D8] bg-[#FAFAF8] px-3.5 py-2.5 text-center text-[11px] leading-relaxed text-[#5B6861]"
    >
      <ShieldAlert size={13} className="mt-0.5 shrink-0 text-[#6B7871]" />
      <span>{MEAL_ESTIMATE_CDSS_DISCLAIMER}</span>
    </p>
  );
}

const TYPE_LABEL: Record<string, string> = {
  sabah: "Sabah",
  öğle: "Öğle",
  akşam: "Akşam",
  ara: "Ara Öğün",
};

type Props = {
  meals: Meal[];
  accent: string;
  onCalibrate?: (meal: Meal) => void;
  onDeleteMeal?: (meal: Meal) => Promise<void> | void;
};

export default function MealList({
  meals,
  accent,
  onCalibrate,
  onDeleteMeal,
}: Props) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleConfirmDelete(meal: Meal) {
    if (!onDeleteMeal || deletingId) return;
    setDeletingId(meal.id);
    try {
      await onDeleteMeal(meal);
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  }
  if (!Array.isArray(meals) || meals.length === 0) {
    return (
      <div className="space-y-4">
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-slate-500">
          Bu danışan henüz öğün kaydetmemiş.
        </div>
        <CdssDisclaimer />
      </div>
    );
  }

  const groups = new Map<string, Meal[]>();
  for (const m of meals) {
    const k = getMealDayIsoKey(m.created_at);
    groups.set(k, [...(groups.get(k) ?? []), m]);
  }

  return (
    <div className="space-y-8">
      <CdssDisclaimer />
      {[...groups.entries()].map(([dayIso, items]) => {
        const total = items.reduce((a, m) => a + getEffectiveMealKcal(m), 0);
        const pendingInDay = items.filter(
          (m) => getReviewStatusMeta(m.review_status).status === "pending_review"
        ).length;

        return (
          <section key={dayIso}>
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <h3 className="font-display text-lg font-semibold text-[#18221D]">
                  {formatDayLabel(items[0].created_at)}
                </h3>
                {pendingInDay > 0 && (
                  <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                    {pendingInDay} onay bekliyor
                  </span>
                )}
              </div>
              <span className="font-mono text-xs font-semibold text-[#4D5A53]">
                Günlük Toplam: {total} kcal
              </span>
            </div>

            <div className="space-y-3.5">
              {items.map((m) => {
                const hasRange =
                  typeof m.ai_kcal_min === "number" &&
                  typeof m.ai_kcal_max === "number" &&
                  Number.isFinite(m.ai_kcal_min) &&
                  Number.isFinite(m.ai_kcal_max);

                const aiRangeText = hasRange
                  ? `${Math.round(m.ai_kcal_min!)}–${Math.round(m.ai_kcal_max!)} kcal`
                  : null;

                const aiMid = getAiMidpointKcal(m);
                const effectiveKcal = getEffectiveMealKcal(m);
                const effectiveMacros = getEffectiveMealMacros(m);
                const statusMeta = getReviewStatusMeta(m.review_status);
                const confidencePct = normalizeConfidencePercent(
                  m.ai_confidence_score
                );
                const confidenceMeta =
                  confidencePct !== null
                    ? getConfidenceBadgeMeta(confidencePct)
                    : null;

                const isCalibratedOrApproved =
                  statusMeta.status === "calibrated" ||
                  statusMeta.status === "verified" ||
                  statusMeta.status === "approved";

                const deltaPct =
                  isCalibratedOrApproved && aiMid !== null
                    ? calculateDeltaPercent(aiMid, effectiveKcal)
                    : null;

                const portionText =
                  asText(m.ai_analysis_raw?.portion_label) ??
                  asText(m.ai_analysis_raw?.portion_estimate);

                const aiNotes =
                  asText(m.ai_analysis_raw?.clinical_notes) ??
                  asText(m.ai_analysis_raw?.notes);

                const clinicianNote =
                  asText(m.clinician_note) ??
                  asText(m.ai_analysis_raw?.clinician_note);

                const dishName = asText(m.ai_analysis_raw?.dish_name) ?? "Öğün";
                const uncertaintyReason = asText(m.ai_uncertainty_reason);
                const mealContext = asText(m.meal_context);
                const allergyAlert = asText(m.ai_analysis_raw?.allergy_alert);

                return (
                  <article
                    key={m.id}
                    className="rounded-2xl border border-[#E5E1D8] bg-white p-4 shadow-2xs transition hover:border-[#D0CABE]"
                  >
                    {/* Üst Satır: Öğün Tipi + Durum & Güven Rozetleri + Saat */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="rounded-full px-2.5 py-1 font-semibold text-white"
                          style={{ backgroundColor: accent }}
                        >
                          {TYPE_LABEL[m.meal_type] ?? m.meal_type ?? "Öğün"}
                        </span>

                        {mealContext && (
                          <span className="rounded-full border border-[#E5E1D8] bg-[#F7F5F0] px-2.5 py-0.5 text-[11px] font-medium text-[#4D5A53]">
                            {mealContext}
                          </span>
                        )}

                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.status !== "pending_review" && (
                            <CheckCircle2 size={12} />
                          )}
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

                        {deltaPct !== null && statusMeta.status === "calibrated" && (
                          <span className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                            Delta {deltaPct > 0 ? "+" : ""}%
                            {deltaPct.toFixed(1)}
                          </span>
                        )}
                      </div>

                      <span className="flex items-center gap-1 text-slate-500">
                        <Clock size={12} />
                        {new Date(m.created_at).toLocaleTimeString("tr-TR", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                    </div>

                    {/* Yemek Başlığı ve HITL Kalibrasyon Aksiyonu */}
                    <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <h4 className="text-base font-semibold text-slate-900">
                          {dishName}
                        </h4>
                        {portionText && (
                          <p className="mt-0.5 text-sm text-slate-500">
                            {portionText}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {onCalibrate && (
                          <button
                            type="button"
                            onClick={() => onCalibrate(m)}
                            style={
                              statusMeta.status === "pending_review"
                                ? { backgroundColor: accent }
                                : undefined
                            }
                            className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                              statusMeta.status === "pending_review"
                                ? "text-white shadow-xs hover:opacity-95"
                                : "border border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100"
                            }`}
                          >
                            <SlidersHorizontal size={14} />
                            {statusMeta.status === "pending_review"
                              ? "Onayla / Kalibre Et"
                              : "Kalibrasyonu Düzenle"}
                          </button>
                        )}

                        {onDeleteMeal &&
                          (confirmDeleteId === m.id ? (
                            <div className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs">
                              <span className="font-medium text-rose-900">
                                Emin misiniz?
                              </span>
                              <button
                                type="button"
                                disabled={deletingId === m.id}
                                onClick={() => void handleConfirmDelete(m)}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-rose-700 disabled:opacity-60"
                              >
                                {deletingId === m.id && (
                                  <Loader2
                                    size={11}
                                    className="animate-spin"
                                  />
                                )}
                                Sil
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === m.id}
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-[11px] font-semibold text-rose-800 transition hover:bg-rose-100 disabled:opacity-60"
                              >
                                Vazgeç
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(m.id)}
                              aria-label="Öğünü sil"
                              title="Öğünü sil"
                              className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#E5E1D8] bg-white px-2.5 py-2 text-xs font-semibold text-[#6B7871] transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                            >
                              <Trash2 size={14} />
                              <span className="hidden sm:inline">Sil</span>
                            </button>
                          ))}
                      </div>
                    </div>

                    {/* Alerjen Uyarısı */}
                    {allergyAlert && (
                      <div className="mt-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                        <AlertTriangle
                          size={14}
                          className="mt-0.5 shrink-0 text-rose-600"
                        />
                        <div>
                          <span className="font-semibold">Alerjen Uyarısı: </span>
                          <span>{allergyAlert}</span>
                        </div>
                      </div>
                    )}

                    {/* AI Belirsizlik Gerekçesi */}
                    {uncertaintyReason && (
                      <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
                        <AlertTriangle
                          size={14}
                          className="mt-0.5 shrink-0 text-amber-600"
                        />
                        <div>
                          <span className="font-semibold">
                            Belirsizlik Notu:{" "}
                          </span>
                          <span>{uncertaintyReason}</span>
                        </div>
                      </div>
                    )}

                    {/* Kalori Aralığı + Makrolar */}
                    <div className="mt-3 grid grid-cols-2 gap-2 text-center text-sm sm:grid-cols-4">
                      <div className="rounded-xl border border-[#E5E1D8]/80 bg-[#FAFAF8] px-2 py-2.5">
                        {aiRangeText ? (
                          <>
                            <div className="flex items-center justify-center gap-1 font-mono font-semibold text-[#18221D]">
                              <Sparkles
                                size={12}
                                className="shrink-0 text-[#7D8882]"
                              />
                              <span>
                                {statusMeta.status === "calibrated" ||
                                statusMeta.status === "verified" ||
                                statusMeta.status === "approved"
                                  ? `${effectiveKcal} kcal`
                                  : aiRangeText}
                              </span>
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] text-[#5B6861]">
                              {statusMeta.status === "calibrated"
                                ? `AI: ${aiRangeText}`
                                : statusMeta.status === "verified" ||
                                    statusMeta.status === "approved"
                                  ? `Onaylı AI: ${aiRangeText}`
                                  : "AI Kalori Aralığı"}
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="font-mono font-semibold text-[#18221D]">
                              {effectiveKcal} kcal
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#5B6861]">
                              {statusMeta.status === "calibrated"
                                ? "Uzman Kalori"
                                : "Kalori"}
                            </div>
                          </>
                        )}
                      </div>

                      <Stat label="Protein" value={`${effectiveMacros.protein}g`} />
                      <Stat label="Karb." value={`${effectiveMacros.carbs}g`} />
                      <Stat label="Yağ" value={`${effectiveMacros.fat}g`} />
                    </div>

                    {/* Uzman Kalibrasyon Notu */}
                    {clinicianNote && (
                      <div className="mt-3 rounded-xl border border-sky-200/80 bg-sky-50/60 px-3 py-2 text-xs text-sky-900">
                        <span className="font-semibold">Uzman Notu: </span>
                        {clinicianNote}
                      </div>
                    )}

                    {/* AI Gözlem Notu */}
                    {aiNotes && (
                      <p className="mt-3 text-xs italic text-slate-600">
                        “{aiNotes}”
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[#E5E1D8]/80 bg-[#FAFAF8] py-2.5">
      <div className="font-mono font-semibold text-[#18221D]">{value}</div>
      <div className="mt-0.5 text-[11px] text-[#5B6861]">{label}</div>
    </div>
  );
}

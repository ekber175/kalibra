"use client";

import { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  MessageSquareHeart,
  ShieldAlert,
  Sparkles,
  Trash2,
  Utensils,
} from "lucide-react";
import {
  formatDayLabel,
  getEffectiveMealKcal,
  getMealDayIsoKey,
  normalizeReviewStatus,
} from "@/lib/calibration";
import { MEAL_ESTIMATE_CDSS_DISCLAIMER } from "@/lib/micronutrients";
import type { ClientPortalMeal } from "@/lib/types";

const MEAL_TYPE_LABEL: Record<string, string> = {
  sabah: "Sabah",
  öğle: "Öğle",
  akşam: "Akşam",
  ara: "Ara Öğün",
};

type Props = {
  meals: ClientPortalMeal[];
  accent: string;
  onAddMeal: () => void;
  onDeleteMeal?: (meal: ClientPortalMeal) => Promise<void> | void;
};

export default function ClientMealFeed({
  meals,
  accent,
  onAddMeal,
  onDeleteMeal,
}: Props) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  async function handleConfirmDelete(meal: ClientPortalMeal) {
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
      <section
        aria-label="Öğün Akışı"
        className="rounded-3xl border border-dashed border-[#D5D0C5] bg-white p-8 text-center"
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F7F5F0] text-[#0F5132]">
          <Utensils size={20} />
        </div>
        <h3 className="font-display mt-3 text-lg font-semibold text-[#18221D]">
          Henüz kayıtlı öğününüz yok
        </h3>
        <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-[#5B6861]">
          İlk tabak fotoğrafınızı yükleyin; AI kalori aralığını ve 10 mikro
          besini çıkarsın, diyetisyeniniz onaylayıp kalibre etsin.
        </p>
        <button
          type="button"
          onClick={onAddMeal}
          style={{ backgroundColor: accent }}
          className="mt-4 inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:opacity-95"
        >
          İlk Öğün Fotoğrafını Ekle
        </button>
      </section>
    );
  }

  const groups = new Map<string, ClientPortalMeal[]>();
  for (const meal of meals) {
    const dayKey = getMealDayIsoKey(meal.created_at);
    groups.set(dayKey, [...(groups.get(dayKey) ?? []), meal]);
  }

  return (
    <section aria-label="Canlı HITL Öğün Akışı" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-tight text-[#18221D]">
            Öğün Akışınız &amp; Uzman Onayları
          </h2>
          <p className="text-xs text-[#5B6861]">
            Diyetisyeninizin onay ve kalibrasyon notları burada anlık görünür
          </p>
        </div>
        <span className="rounded-full border border-[#E5E1D8] bg-white px-2.5 py-1 font-mono text-[11px] font-semibold text-[#4D5A53]">
          {meals.length} kayıt
        </span>
      </div>

      {[...groups.entries()].map(([dayIso, items]) => {
        const dayTotal = items.reduce(
          (sum, meal) => sum + getEffectiveMealKcal(meal),
          0
        );

        return (
          <div key={dayIso} className="space-y-3">
            <div className="flex items-baseline justify-between gap-2 px-1">
              <h3 className="font-display text-base font-semibold text-[#18221D]">
                {formatDayLabel(items[0].created_at)}
              </h3>
              <span className="font-mono text-xs font-semibold text-[#5B6861]">
                {dayTotal} kcal
              </span>
            </div>

            <div className="space-y-3">
              {items.map((meal) => {
                const status = normalizeReviewStatus(meal.review_status);
                const isPending = status === "pending_review";
                const isVerified =
                  status === "verified" || status === "approved";
                const isCalibrated = status === "calibrated";

                const hasRange =
                  typeof meal.ai_kcal_min === "number" &&
                  typeof meal.ai_kcal_max === "number" &&
                  Number.isFinite(meal.ai_kcal_min) &&
                  Number.isFinite(meal.ai_kcal_max);

                const aiRangeText = hasRange
                  ? `${Math.round(meal.ai_kcal_min!)}–${Math.round(
                      meal.ai_kcal_max!
                    )} kcal`
                  : null;

                const effectiveKcal = getEffectiveMealKcal(meal);
                const protein = Math.round(
                  meal.macros?.protein ?? meal.protein ?? 0
                );
                const carbs = Math.round(meal.macros?.carbs ?? meal.carbs ?? 0);
                const fat = Math.round(meal.macros?.fat ?? meal.fat ?? 0);

                return (
                  <article
                    key={meal.id}
                    className={`rounded-3xl border bg-white p-4 shadow-2xs transition sm:p-5 ${
                      isCalibrated
                        ? "border-emerald-200/90"
                        : isVerified
                          ? "border-[#0F5132]/25"
                          : "border-[#E5E1D8]"
                    }`}
                  >
                    {/* Üst Satır: Öğün Tipi + HITL Durum Rozeti + Saat */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
                          style={{ backgroundColor: accent }}
                        >
                          {MEAL_TYPE_LABEL[meal.meal_type] ?? meal.meal_type}
                        </span>

                        {meal.meal_context && (
                          <span className="rounded-full border border-[#E5E1D8] bg-[#F7F5F0] px-2.5 py-0.5 text-[11px] font-medium text-[#4D5A53]">
                            {meal.meal_context}
                          </span>
                        )}

                        {isPending && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
                            <Clock size={12} />
                            Uzman İncelemesi Bekleniyor
                          </span>
                        )}

                        {isVerified && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-[#0F5132]/25 bg-[#0F5132]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#0F5132]">
                            <CheckCircle2 size={12} />
                            Diyetisyen Onayladı
                          </span>
                        )}

                        {isCalibrated && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-900">
                            <CheckCircle2 size={12} />
                            Diyetisyen Kalibre Etti
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#6B7871]">
                          <Clock size={11} />
                          {new Date(meal.created_at).toLocaleTimeString(
                            "tr-TR",
                            {
                              hour: "2-digit",
                              minute: "2-digit",
                            }
                          )}
                        </span>

                        {onDeleteMeal &&
                          (confirmDeleteId === meal.id ? (
                            <div className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2 py-1 text-[11px]">
                              <span className="font-medium text-rose-900">
                                Silinsin mi?
                              </span>
                              <button
                                type="button"
                                disabled={deletingId === meal.id}
                                onClick={() => void handleConfirmDelete(meal)}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2 py-0.5 font-semibold text-white transition hover:bg-rose-700 disabled:opacity-60"
                              >
                                {deletingId === meal.id && (
                                  <Loader2
                                    size={10}
                                    className="animate-spin"
                                  />
                                )}
                                Sil
                              </button>
                              <button
                                type="button"
                                disabled={deletingId === meal.id}
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded-lg border border-rose-200 bg-white px-1.5 py-0.5 font-semibold text-rose-800 transition hover:bg-rose-100 disabled:opacity-60"
                              >
                                Vazgeç
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(meal.id)}
                              aria-label="Öğünü sil"
                              title="Öğünü sil"
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E1D8] bg-[#FAFAF8] px-2 py-1 text-[11px] font-semibold text-[#6B7871] transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                            >
                              <Trash2 size={12} />
                              <span>Sil</span>
                            </button>
                          ))}
                      </div>
                    </div>

                    {/* Yemek Adı & Porsiyon */}
                    <div className="mt-3">
                      <h4 className="text-base font-semibold text-[#18221D]">
                        {meal.dish_name}
                      </h4>
                      {meal.portion_label && (
                        <p className="mt-0.5 text-xs text-[#5B6861]">
                          {meal.portion_label}
                        </p>
                      )}
                    </div>

                    {/* Kalori & Makrolar */}
                    <div className="mt-3.5 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                      <div
                        className={`rounded-2xl border px-2.5 py-2.5 ${
                          isPending
                            ? "border-amber-200/80 bg-amber-50/40"
                            : "border-[#E5E1D8]/90 bg-[#FAFAF8]"
                        }`}
                      >
                        <div className="flex items-center justify-center gap-1 font-mono text-sm font-semibold text-[#18221D]">
                          {isPending && (
                            <Sparkles
                              size={12}
                              className="shrink-0 text-amber-600"
                            />
                          )}
                          <span>
                            {isPending && aiRangeText
                              ? aiRangeText
                              : `${effectiveKcal} kcal`}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[10px] font-medium text-[#5B6861]">
                          {isPending
                            ? "AI Tahmini Aralık"
                            : isCalibrated
                              ? aiRangeText
                                ? `İlk AI: ${aiRangeText}`
                                : "Kalibre Kalori"
                              : "Kesinleşen Kalori"}
                        </div>
                      </div>

                      <MacroPill label="Protein" value={`${protein}g`} />
                      <MacroPill label="Karb." value={`${carbs}g`} />
                      <MacroPill label="Yağ" value={`${fat}g`} />
                    </div>

                    {/* Kırmızı Alerjen Uyarısı */}
                    {(meal.allergy_alert ||
                      meal.ai_analysis_raw?.allergy_alert) && (
                      <div
                        role="alert"
                        className="mt-3 flex items-start gap-2 rounded-2xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-950"
                      >
                        <AlertTriangle
                          size={14}
                          className="mt-0.5 shrink-0 text-rose-600"
                        />
                        <div>
                          <span className="font-bold text-rose-900">
                            Alerjen Uyarısı:{" "}
                          </span>
                          <span>
                            {meal.allergy_alert ??
                              meal.ai_analysis_raw?.allergy_alert}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Bekleyen Öğün Bilgilendirme + Kişiselleştirilmiş AI Ön Yorumu */}
                    {isPending && (
                      <div className="mt-3 space-y-2 rounded-2xl border border-amber-200/70 bg-amber-50/50 px-3.5 py-3 text-xs text-amber-950">
                        {(meal.preliminary_comment ||
                          meal.ai_analysis_raw?.preliminary_comment) && (
                          <div className="flex items-start gap-2 text-[#18221D]">
                            <Sparkles
                              size={13}
                              className="mt-0.5 shrink-0 text-[#0F5132]"
                            />
                            <div>
                              <span className="font-semibold text-[#0F5132]">
                                AI Ön Yorumu:{" "}
                              </span>
                              <span className="leading-relaxed">
                                {meal.preliminary_comment ??
                                  meal.ai_analysis_raw?.preliminary_comment}
                              </span>
                            </div>
                          </div>
                        )}
                        <p className="text-[11px] font-medium text-amber-900">
                          Diyetisyeniniz kontrol ettiğinde kesinleşecektir.
                        </p>
                        {meal.uncertainty_reason && (
                          <p className="flex items-start gap-1.5 text-[11px] text-amber-800/90">
                            <AlertTriangle
                              size={12}
                              className="mt-0.5 shrink-0 text-amber-600"
                            />
                            <span>{meal.uncertainty_reason}</span>
                          </p>
                        )}
                      </div>
                    )}

                    {/* Vurgulu Diyetisyen Notu Kutusu */}
                    {meal.clinician_note && (
                      <div className="mt-3 rounded-2xl border border-[#0F5132]/20 bg-[#0F5132]/[0.06] px-4 py-3 text-xs text-[#18221D]">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-[#0F5132]">
                          <MessageSquareHeart size={13} />
                          Diyetisyen Notu
                        </div>
                        <p className="mt-1 leading-relaxed text-[#24342C]">
                          {meal.clinician_note}
                        </p>
                      </div>
                    )}

                    {/* AI Gözlem Notu (uzman notu yoksa ve pending değilse hafifçe göster) */}
                    {!isPending && !meal.clinician_note && meal.clinical_notes && (
                      <p className="mt-3 text-xs italic leading-relaxed text-[#5B6861]">
                        “{meal.clinical_notes}”
                      </p>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        );
      })}

      {/* CDSS Uyarı Alt Notu */}
      <p
        role="note"
        className="flex items-start gap-2 rounded-2xl border border-[#E5E1D8] bg-white px-4 py-3 text-[11px] leading-relaxed text-[#5B6861]"
      >
        <ShieldAlert size={14} className="mt-0.5 shrink-0 text-[#7D8882]" />
        <span>{MEAL_ESTIMATE_CDSS_DISCLAIMER}</span>
      </p>
    </section>
  );
}

function MacroPill({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-[#E5E1D8]/90 bg-[#FAFAF8] py-2.5">
      <div className="font-mono text-sm font-semibold text-[#18221D]">
        {value}
      </div>
      <div className="mt-0.5 text-[10px] font-medium text-[#5B6861]">
        {label}
      </div>
    </div>
  );
}

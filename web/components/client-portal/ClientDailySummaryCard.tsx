"use client";

import { Calendar, CheckCircle2, Clock, Flame } from "lucide-react";
import {
  formatDayLabel,
  formatShortDayTab,
  getEffectiveMealKcal,
  getEffectiveMealMacros,
  normalizeReviewStatus,
} from "@/lib/calibration";
import { getTodayIstanbulDateIso } from "@/lib/personalization";
import type { ClientPortalMeal, ClientPortalProfile } from "@/lib/types";

export type PortalDayGroup = {
  iso: string;
  firstCreatedAt: string;
  items: ClientPortalMeal[];
};

type Props = {
  client: ClientPortalProfile;
  dayGroups: PortalDayGroup[];
  selectedDayIso: string | null;
  onSelectDay: (iso: string) => void;
  accent: string;
};

type MacroBarItem = {
  label: string;
  value: number;
  target: number | null;
  color: string;
  trackColor: string;
};

export default function ClientDailySummaryCard({
  client,
  dayGroups,
  selectedDayIso,
  onSelectDay,
  accent,
}: Props) {
  const todayIso = getTodayIstanbulDateIso();
  const hasTodayGroup = dayGroups.some((g) => g.iso === todayIso);
  const effectiveDayIso = selectedDayIso ?? todayIso;
  const activeGroup =
    dayGroups.find((g) => g.iso === effectiveDayIso) ?? null;

  const dayMeals = activeGroup?.items ?? [];
  const dayLabel =
    effectiveDayIso === todayIso
      ? "Bugün"
      : activeGroup
        ? formatDayLabel(activeGroup.firstCreatedAt)
        : "Bugün";

  const consumedCalories = dayMeals.reduce(
    (sum, meal) => sum + getEffectiveMealKcal(meal),
    0
  );
  const consumedProtein = dayMeals.reduce(
    (sum, meal) => sum + getEffectiveMealMacros(meal).protein,
    0
  );
  const consumedCarbs = dayMeals.reduce(
    (sum, meal) => sum + getEffectiveMealMacros(meal).carbs,
    0
  );
  const consumedFat = dayMeals.reduce(
    (sum, meal) => sum + getEffectiveMealMacros(meal).fat,
    0
  );

  const targetCalories =
    typeof client.target_calories === "number" && client.target_calories > 0
      ? Math.round(client.target_calories)
      : null;

  const remainingCalories =
    targetCalories !== null ? targetCalories - consumedCalories : null;

  const caloriePercent =
    targetCalories !== null
      ? Math.min(100, Math.max(0, Math.round((consumedCalories / targetCalories) * 100)))
      : 0;

  const pendingCount = dayMeals.filter(
    (m) => normalizeReviewStatus(m.review_status) === "pending_review"
  ).length;
  const finalizedCount = dayMeals.length - pendingCount;

  const macros: MacroBarItem[] = [
    {
      label: "Protein",
      value: consumedProtein,
      target:
        typeof client.target_protein === "number" && client.target_protein > 0
          ? Math.round(client.target_protein)
          : null,
      color: accent,
      trackColor: "#E6EFEA",
    },
    {
      label: "Karbonhidrat",
      value: consumedCarbs,
      target:
        typeof client.target_carbs === "number" && client.target_carbs > 0
          ? Math.round(client.target_carbs)
          : null,
      color: "#D97706",
      trackColor: "#FBF1DE",
    },
    {
      label: "Yağ",
      value: consumedFat,
      target:
        typeof client.target_fat === "number" && client.target_fat > 0
          ? Math.round(client.target_fat)
          : null,
      color: "#0284C7",
      trackColor: "#E4F1FA",
    },
  ];

  return (
    <section
      aria-label="Günlük Beslenme Özeti"
      className="rounded-3xl border border-[#E5E1D8] bg-white p-5 shadow-2xs sm:p-6"
    >
      {/* Üst Başlık ve Gün Sekmeleri */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#5B6861]">
            <Flame size={13} style={{ color: accent }} />
            Günlük Beslenme Özeti
          </span>
          <h2 className="font-display mt-1 text-xl font-semibold tracking-tight text-[#18221D]">
            {dayLabel}
          </h2>
        </div>

        {(dayGroups.length > 1 || (dayGroups.length === 1 && !hasTodayGroup)) && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Calendar size={13} className="text-[#7D8882]" />
            {!hasTodayGroup && (
              <button
                type="button"
                onClick={() => onSelectDay(todayIso)}
                style={
                  effectiveDayIso === todayIso
                    ? { backgroundColor: accent, borderColor: accent }
                    : undefined
                }
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  effectiveDayIso === todayIso
                    ? "text-white shadow-2xs"
                    : "border-[#E5E1D8] bg-[#FAFAF8] text-[#4D5A53] hover:border-[#CBC5B8] hover:bg-[#F7F5F0]"
                }`}
              >
                Bugün
              </button>
            )}
            {dayGroups.slice(0, hasTodayGroup ? 4 : 3).map((group) => {
              const isSelected = effectiveDayIso === group.iso;
              return (
                <button
                  key={group.iso}
                  type="button"
                  onClick={() => onSelectDay(group.iso)}
                  style={
                    isSelected
                      ? { backgroundColor: accent, borderColor: accent }
                      : undefined
                  }
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    isSelected
                      ? "text-white shadow-2xs"
                      : "border-[#E5E1D8] bg-[#FAFAF8] text-[#4D5A53] hover:border-[#CBC5B8] hover:bg-[#F7F5F0]"
                  }`}
                >
                  {formatShortDayTab(group.firstCreatedAt)}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Kalori Hedef İlerleme Kartı */}
      <div className="mt-4 rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[#5B6861]">
              Alınan / Hedef Enerji
            </div>
            <div className="mt-1 flex items-baseline gap-1.5 font-mono">
              <span className="text-3xl font-semibold tracking-tight text-[#18221D]">
                {consumedCalories}
              </span>
              <span className="text-sm font-medium text-[#5B6861]">
                / {targetCalories ?? "—"} kcal
              </span>
            </div>
          </div>

          <div className="text-right">
            {remainingCalories !== null ? (
              <>
                <div className="text-[11px] font-medium text-[#5B6861]">
                  {remainingCalories >= 0 ? "Kalan Kalori" : "Hedef Aşımı"}
                </div>
                <div
                  className={`mt-0.5 font-mono text-base font-semibold ${
                    remainingCalories >= 0 ? "text-[#0F5132]" : "text-amber-700"
                  }`}
                >
                  {remainingCalories >= 0
                    ? `${remainingCalories} kcal`
                    : `+${Math.abs(remainingCalories)} kcal`}
                </div>
              </>
            ) : (
              <span className="text-xs text-[#6B7871]">
                Hedef belirlenmedi
              </span>
            )}
          </div>
        </div>

        {/* İlerleme Çubuğu */}
        <div
          role="progressbar"
          aria-valuenow={caloriePercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Günlük kalori hedefi ilerlemesi"
          className="mt-3.5 h-2.5 w-full overflow-hidden rounded-full bg-[#E8E3D9]"
        >
          <div
            className="h-full rounded-full transition-all duration-700 ease-out"
            style={{
              width: `${caloriePercent}%`,
              backgroundColor:
                remainingCalories !== null && remainingCalories < 0
                  ? "#D97706"
                  : accent,
            }}
          />
        </div>

        {/* Günlük Öğün Durumu Özeti */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5B6861]">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1 font-medium text-[#0F5132]">
              <CheckCircle2 size={12} />
              <span className="font-mono font-semibold">{finalizedCount}</span>{" "}
              uzman onaylı
            </span>
            {pendingCount > 0 && (
              <span className="inline-flex items-center gap-1 font-medium text-amber-800">
                <Clock size={12} />
                <span className="font-mono font-semibold">{pendingCount}</span>{" "}
                inceleme bekliyor
              </span>
            )}
          </div>
          {targetCalories !== null && (
            <span className="font-mono font-semibold text-[#4D5A53]">
              %{Math.round((consumedCalories / targetCalories) * 100)}
            </span>
          )}
        </div>
      </div>

      {/* 3 Yatay Makro Çubuğu: Protein, Karbonhidrat, Yağ */}
      <div className="mt-4 space-y-3">
        {macros.map((macro) => {
          const pct =
            macro.target && macro.target > 0
              ? Math.min(100, Math.round((macro.value / macro.target) * 100))
              : macro.value > 0
                ? 35
                : 0;

          return (
            <div key={macro.label}>
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#18221D]">
                  {macro.label}
                </span>
                <span className="font-mono text-[#4D5A53]">
                  <strong className="font-semibold text-[#18221D]">
                    {macro.value}g
                  </strong>{" "}
                  / {macro.target ? `${macro.target}g` : "—"}
                </span>
              </div>
              <div
                className="h-2 w-full overflow-hidden rounded-full"
                style={{ backgroundColor: macro.trackColor }}
              >
                <div
                  className="h-full rounded-full transition-all duration-700 ease-out"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: macro.color,
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

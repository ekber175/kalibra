"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Calendar,
  ChevronRight,
  FlaskConical,
  Sparkles,
} from "lucide-react";
import {
  formatDayLabel,
  formatShortDayTab,
  getMealDayIsoKey,
} from "@/lib/calibration";
import { getTodayIstanbulDateIso } from "@/lib/personalization";
import {
  ALL_MICRONUTRIENT_KEYS,
  calculateMicronutrientRDA,
  MICRONUTRIENT_EDUCATION,
  MINERAL_KEYS,
  sumDailyMicronutrients,
  VITAMIN_FIBER_KEYS,
  type AnthropometricProfile,
  type MicronutrientKey,
  type MicronutrientUnit,
} from "@/lib/micronutrients";
import type { Meal } from "@/lib/types";
import MicronutrientModal, {
  EXACT_CLINICAL_BOUNDARY_NOTE,
} from "@/components/MicronutrientModal";

type Props = {
  client: AnthropometricProfile & { id: string };
  meals: Meal[];
  accent: string;
};

type RingTheme = {
  color: string;
  trackColor: string;
  softBg: string;
};

const RING_THEMES: Record<MicronutrientKey, RingTheme> = {
  magnesium_mg: {
    color: "#6366F1",
    trackColor: "#E0E7FF",
    softBg: "hover:border-indigo-200 hover:bg-indigo-50/30",
  },
  iron_mg: {
    color: "#E11D48",
    trackColor: "#FFE4E6",
    softBg: "hover:border-rose-200 hover:bg-rose-50/30",
  },
  potassium_mg: {
    color: "#0EA5E9",
    trackColor: "#E0F2FE",
    softBg: "hover:border-sky-200 hover:bg-sky-50/30",
  },
  calcium_mg: {
    color: "#0284C7",
    trackColor: "#E0F2FE",
    softBg: "hover:border-sky-200 hover:bg-sky-50/30",
  },
  zinc_mg: {
    color: "#8B5CF6",
    trackColor: "#EDE9FE",
    softBg: "hover:border-violet-200 hover:bg-violet-50/30",
  },
  sodium_mg: {
    color: "#F59E0B",
    trackColor: "#FEF3C7",
    softBg: "hover:border-amber-200 hover:bg-amber-50/30",
  },
  fiber_g: {
    color: "#10B981",
    trackColor: "#D1FAE5",
    softBg: "hover:border-emerald-200 hover:bg-emerald-50/30",
  },
  vitamin_c_mg: {
    color: "#F97316",
    trackColor: "#FFEDD5",
    softBg: "hover:border-orange-200 hover:bg-orange-50/30",
  },
  vitamin_b12_mcg: {
    color: "#EC4899",
    trackColor: "#FCE7F3",
    softBg: "hover:border-pink-200 hover:bg-pink-50/30",
  },
  folate_mcg: {
    color: "#14B8A6",
    trackColor: "#CCFBF1",
    softBg: "hover:border-teal-200 hover:bg-teal-50/30",
  },
};

function formatCompact(value: number, unit: MicronutrientUnit): string {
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

function resolveRingVisual(
  key: MicronutrientKey,
  percent: number,
  isUpperLimit?: boolean
): RingTheme & { warningBadge?: string } {
  const base = RING_THEMES[key];
  if (!isUpperLimit) return base;

  if (percent > 100) {
    return {
      color: "#E11D48",
      trackColor: "#FFE4E6",
      softBg: "hover:border-rose-300 hover:bg-rose-50/40",
      warningBadge: "Üst Sınır Aşıldı",
    };
  }
  if (percent >= 80) {
    return {
      color: "#D97706",
      trackColor: "#FEF3C7",
      softBg: "hover:border-amber-300 hover:bg-amber-50/40",
      warningBadge: "Üst Sınıra Yakın",
    };
  }
  return {
    color: "#0D9488",
    trackColor: "#CCFBF1",
    softBg: "hover:border-teal-200 hover:bg-teal-50/30",
    warningBadge: "Dengeli",
  };
}

export default function MicronutrientRings({ client, meals, accent }: Props) {
  const [selectedDayIso, setSelectedDayIso] = useState<string | null>(null);
  const [activeNutrient, setActiveNutrient] = useState<MicronutrientKey | null>(
    null
  );
  const [animatedKey, setAnimatedKey] = useState<string | null>(null);

  const dayGroups = useMemo(() => {
    const map = new Map<
      string,
      { iso: string; firstCreatedAt: string; items: Meal[] }
    >();
    for (const meal of meals) {
      const iso = getMealDayIsoKey(meal.created_at);
      const existing = map.get(iso);
      if (existing) {
        existing.items.push(meal);
      } else {
        map.set(iso, { iso, firstCreatedAt: meal.created_at, items: [meal] });
      }
    }
    return [...map.values()];
  }, [meals]);

  const todayIso = getTodayIstanbulDateIso();
  const hasTodayGroup = dayGroups.some((g) => g.iso === todayIso);
  const effectiveDayIso = selectedDayIso ?? todayIso;

  const resolvedDay = useMemo(() => {
    return dayGroups.find((g) => g.iso === effectiveDayIso) ?? null;
  }, [dayGroups, effectiveDayIso]);

  // Halka animasyonu: anahtar değişince türetilmiş `animated` false olur,
  // bir sonraki karede true'ya geçer (effect içinde senkron setState yok).
  const animationKey = `${client.id}|${effectiveDayIso}|${meals.length}`;
  const animated = animatedKey === animationKey;

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      setAnimatedKey(animationKey);
    });
    return () => cancelAnimationFrame(id);
  }, [animationKey]);

  const rda = useMemo(() => calculateMicronutrientRDA(client), [client]);

  const totals = useMemo(
    () =>
      sumDailyMicronutrients(
        (resolvedDay?.items ?? []).map((m) => m.estimated_micronutrients)
      ),
    [resolvedDay]
  );

  const dayLabel =
    effectiveDayIso === todayIso
      ? "Bugün"
      : resolvedDay
        ? formatDayLabel(resolvedDay.firstCreatedAt)
        : "Bugün";

  const hasAnyMicronutrientData = ALL_MICRONUTRIENT_KEYS.some(
    (key) => totals[key] > 0
  );

  const itemMap = useMemo(() => {
    const entries = ALL_MICRONUTRIENT_KEYS.map((key) => {
      const education = MICRONUTRIENT_EDUCATION[key];
      const intake = totals[key];
      const target = rda[key];
      const percent = target > 0 ? Math.round((intake / target) * 100) : 0;
      const visual = resolveRingVisual(key, percent, education.isUpperLimit);
      return [
        key,
        {
          key,
          label: education.label,
          unit: education.unit,
          isUpperLimit: Boolean(education.isUpperLimit),
          intake,
          target,
          percent,
          ...visual,
        },
      ] as const;
    });
    return Object.fromEntries(entries) as Record<
      MicronutrientKey,
      {
        key: MicronutrientKey;
        label: string;
        unit: MicronutrientUnit;
        isUpperLimit: boolean;
        intake: number;
        target: number;
        percent: number;
        color: string;
        trackColor: string;
        softBg: string;
        warningBadge?: string;
      }
    >;
  }, [totals, rda]);

  const activeItem = activeNutrient ? itemMap[activeNutrient] : null;

  const radius = 34;
  const circumference = 2 * Math.PI * radius;

  const renderRingCard = (key: MicronutrientKey) => {
    const item = itemMap[key];
    const clampedPct = Math.min(100, Math.max(0, item.percent));
    const dashOffset = animated
      ? circumference - (clampedPct / 100) * circumference
      : circumference;
    const sodiumExceeded = item.isUpperLimit && item.percent > 100;

    return (
      <button
        key={item.key}
        type="button"
        onClick={() => setActiveNutrient(item.key)}
        className={`group flex flex-col items-center rounded-2xl border p-3 text-center transition duration-200 hover:-translate-y-0.5 hover:shadow-xs focus:outline-none focus:ring-2 focus:ring-[#0F5132]/15 ${
          sodiumExceeded
            ? "border-rose-300 bg-rose-50/50"
            : "border-[#E5E1D8] bg-[#FAFAF8]"
        } ${item.softBg}`}
      >
        <div className="relative flex h-20 w-20 items-center justify-center">
          <svg
            className="h-20 w-20 -rotate-90"
            viewBox="0 0 88 88"
            aria-hidden="true"
          >
            <circle
              cx="44"
              cy="44"
              r={radius}
              fill="none"
              stroke={item.trackColor}
              strokeWidth="7.5"
            />
            <circle
              cx="44"
              cy="44"
              r={radius}
              fill="none"
              stroke={item.color}
              strokeWidth="7.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              style={{
                transition:
                  "stroke-dashoffset 750ms cubic-bezier(0.22, 1, 0.36, 1)",
              }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span
              className={`font-mono text-base font-semibold tracking-tight ${
                sodiumExceeded ? "text-rose-700" : "text-[#18221D]"
              }`}
            >
              %{item.percent}
            </span>
            <span className="text-[9px] font-semibold uppercase tracking-wide text-[#7D8882]">
              {item.isUpperLimit ? "Üst Sınır" : "RDA"}
            </span>
          </div>
        </div>

        <div className="mt-2 flex items-center gap-1 text-sm font-semibold text-[#18221D]">
          <span>{item.label}</span>
          {sodiumExceeded && (
            <AlertTriangle size={13} className="shrink-0 text-rose-600" />
          )}
        </div>

        <div className="mt-0.5 font-mono text-[11px] font-medium text-[#4D5A53]">
          {formatCompact(item.intake, item.unit)} /{" "}
          {item.isUpperLimit ? "≤" : ""}
          {formatCompact(item.target, item.unit)} {item.unit}
        </div>

        {item.isUpperLimit && item.warningBadge ? (
          <span
            className={`mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
              item.percent > 100
                ? "bg-rose-100 text-rose-800"
                : item.percent >= 80
                  ? "bg-amber-100 text-amber-800"
                  : "bg-teal-50 text-teal-800"
            }`}
          >
            {item.warningBadge}
          </span>
        ) : (
          <span className="mt-1 inline-flex items-center gap-0.5 text-[11px] font-semibold text-slate-400 transition group-hover:text-slate-700">
            Klinik bilgi
            <ChevronRight size={12} />
          </span>
        )}
      </button>
    );
  };

  return (
    <section
      aria-label="Günlük Tahmini Mikro Besin Katkısı (10 Klinik Gösterge)"
      className="mb-6 rounded-2xl border border-[#E5E1D8] bg-white p-5 shadow-2xs"
    >
      {/* Üst Başlık ve Gün Seçici */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display flex items-center gap-2 text-lg font-semibold tracking-tight text-[#18221D]">
              <Sparkles size={16} style={{ color: accent }} />
              Mikro Besin Profili (10 Gösterge)
            </h3>
            <span className="rounded-full border border-[#E5E1D8] bg-[#F7F5F0] px-2.5 py-0.5 text-[11px] font-semibold text-[#4D5A53]">
              {rda.usedDefaultProfile
                ? "Yetişkin Referans RDA"
                : "Antropometrik RDA"}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-[#5B6861]">
            Tahmini Besin Katkısı · Klinik bilgi ve biyokimya sınır notu için
            herhangi bir halkaya tıklayın
          </p>
        </div>

        {dayGroups.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5">
            <Calendar size={14} className="mr-0.5 text-slate-400" />
            {!hasTodayGroup && (
              <button
                type="button"
                onClick={() => setSelectedDayIso(todayIso)}
                style={
                  effectiveDayIso === todayIso
                    ? { backgroundColor: accent, borderColor: accent }
                    : undefined
                }
                className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                  effectiveDayIso === todayIso
                    ? "text-white shadow-2xs"
                    : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-slate-100"
                }`}
              >
                Bugün
              </button>
            )}
            {dayGroups.slice(0, hasTodayGroup ? 5 : 4).map((group) => {
              const isSelected = effectiveDayIso === group.iso;
              return (
                <button
                  key={group.iso}
                  type="button"
                  onClick={() => setSelectedDayIso(group.iso)}
                  style={
                    isSelected
                      ? { backgroundColor: accent, borderColor: accent }
                      : undefined
                  }
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    isSelected
                      ? "text-white shadow-2xs"
                      : "border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 hover:bg-slate-100"
                  }`}
                >
                  {formatShortDayTab(group.firstCreatedAt)}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Kategori 1: Mineraller (6) */}
      <div className="mt-5">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Mineraller (6)
          </h4>
          <span className="text-[11px] text-slate-400">
            Sodyum üst sınır (CDRR / WHO) olarak izlenir
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {MINERAL_KEYS.map(renderRingCard)}
        </div>
      </div>

      {/* Kategori 2: Vitamin & Lif (4) */}
      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Vitamin &amp; Lif (4)
          </h4>
          <span className="text-[11px] text-slate-400">
            {rda.estimatedTdeeKcal
              ? `Lif hedefi TDEE (~${rda.estimatedTdeeKcal} kcal) bazlı`
              : "Yaş ve cinsiyet referanslı"}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {VITAMIN_FIBER_KEYS.map(renderRingCard)}
        </div>
      </div>

      {/* Veri yoksa bilgilendirici not + Zorunlu CDSS Sınır Notu */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E1D8] bg-[#F7F5F0] px-3.5 py-2.5 text-[11px] text-[#4D5A53]">
        <span className="flex items-start gap-2">
          <FlaskConical
            size={14}
            className="mt-0.5 shrink-0 text-[#5B6861]"
          />
          <span>
            <strong className="font-semibold text-[#18221D]">
              Klinik Sınır Notu:{" "}
            </strong>
            {EXACT_CLINICAL_BOUNDARY_NOTE}
          </span>
        </span>
        {!hasAnyMicronutrientData && resolvedDay && (
          <span className="text-[11px] font-medium text-slate-400">
            Seçili günde mikro besin verisi içeren öğün henüz yok (eski kayıtlar
            güvenle 0 olarak gösterilir).
          </span>
        )}
      </div>

      {/* Tıklanabilir Klinik Bilgi Kartı Modalı */}
      {activeItem && (
        <MicronutrientModal
          nutrientKey={activeItem.key}
          intake={activeItem.intake}
          target={activeItem.target}
          percent={activeItem.percent}
          dayLabel={dayLabel}
          usedDefaultProfile={rda.usedDefaultProfile}
          ringColor={activeItem.color}
          onClose={() => setActiveNutrient(null)}
        />
      )}
    </section>
  );
}

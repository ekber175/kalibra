"use client";

import { useEffect, useMemo } from "react";
import {
  AlertTriangle,
  Droplets,
  FileText,
  FlaskConical,
  Leaf,
  Printer,
  Scale,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  getEffectiveMealKcal,
  getEffectiveMealMacros,
  getMealDayIsoKey,
  normalizeReviewStatus,
} from "@/lib/calibration";
import {
  ALL_MICRONUTRIENT_KEYS,
  calculateMicronutrientRDA,
  MICRONUTRIENT_EDUCATION,
  sumDailyMicronutrients,
  type MicronutrientUnit,
} from "@/lib/micronutrients";
import {
  DEFAULT_DAILY_WATER_GOAL_ML,
  getTodayIstanbulDateIso,
  normalizeStringArray,
} from "@/lib/personalization";
import { EXACT_CLINICAL_BOUNDARY_NOTE } from "@/components/MicronutrientModal";
import type {
  Client,
  ClientWeightLog,
  Clinic,
  ClinicCalibrationMetrics,
  Meal,
} from "@/lib/types";

type Props = {
  clinic: Clinic;
  client: Client;
  meals: Meal[];
  weightLogs: ClientWeightLog[];
  todayWaterMl: number;
  calibrationMetrics: ClinicCalibrationMetrics;
  accent: string;
  onClose: () => void;
};

const SEX_LABEL: Record<string, string> = {
  female: "Kadın",
  male: "Erkek",
  other: "Belirtilmemiş",
};

const MEAL_TYPE_LABEL: Record<string, string> = {
  sabah: "Sabah",
  öğle: "Öğle",
  akşam: "Akşam",
  ara: "Ara Öğün",
};

function formatNutrientAmount(value: number, unit: MicronutrientUnit): string {
  if (unit === "g" || unit === "mcg") {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
  }
  return value < 25 && !Number.isInteger(value)
    ? value.toFixed(1)
    : String(Math.round(value));
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "short",
  });
}

function getMicroStatus(
  percent: number,
  isUpperLimit?: boolean
): { label: string; className: string } {
  if (isUpperLimit) {
    if (percent > 100) {
      return { label: "Üst Sınır Aşıldı", className: "bg-rose-100 text-rose-800" };
    }
    if (percent >= 80) {
      return { label: "Üst Sınıra Yakın", className: "bg-amber-100 text-amber-900" };
    }
    return { label: "Dengeli", className: "bg-emerald-100 text-emerald-800" };
  }
  if (percent >= 80) {
    return { label: "Hedefe Yakın", className: "bg-emerald-100 text-emerald-800" };
  }
  if (percent >= 50) {
    return { label: "Kısmi", className: "bg-amber-100 text-amber-900" };
  }
  return { label: "Düşük", className: "bg-rose-100 text-rose-800" };
}

export default function ClinicSummaryReportModal({
  clinic,
  client,
  meals,
  weightLogs,
  todayWaterMl,
  calibrationMetrics,
  accent,
  onClose,
}: Props) {
  useEffect(() => {
    document.body.classList.add("printing-clinical-report");
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.classList.remove("printing-clinical-report");
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose]);

  const reportDate = useMemo(
    () =>
      new Date().toLocaleDateString("tr-TR", {
        day: "numeric",
        month: "long",
        year: "numeric",
      }),
    []
  );

  // Bugünün (Europe/Istanbul) öğünleri: su uyumuyla aynı günü baz alır,
  // bugün öğün yoksa eski güne sessizce zıplamak yerine 0 gösterir.
  const latestDaySummary = useMemo(() => {
    const todayIso = getTodayIstanbulDateIso();
    const items = meals.filter(
      (m) => getMealDayIsoKey(m.created_at) === todayIso
    );
    return {
      label: `Bugün (${reportDate})`,
      items,
      calories: items.reduce((s, m) => s + getEffectiveMealKcal(m), 0),
      protein: items.reduce((s, m) => s + getEffectiveMealMacros(m).protein, 0),
      carbs: items.reduce((s, m) => s + getEffectiveMealMacros(m).carbs, 0),
      fat: items.reduce((s, m) => s + getEffectiveMealMacros(m).fat, 0),
    };
  }, [meals, reportDate]);

  const rda = useMemo(() => calculateMicronutrientRDA(client), [client]);
  const microTotals = useMemo(
    () =>
      sumDailyMicronutrients(
        latestDaySummary.items.map((m) => m.estimated_micronutrients)
      ),
    [latestDaySummary.items]
  );

  // Kilo grafiği (kompakt baskı uyumlu SVG)
  const weightSummary = useMemo(() => {
    const asc = [...weightLogs].sort(
      (a, b) =>
        new Date(a.logged_at).getTime() - new Date(b.logged_at).getTime()
    );
    const first = asc[0] ?? null;
    const latest = asc[asc.length - 1] ?? null;
    const currentKg = latest?.weight_kg ?? client.weight_kg ?? null;
    const targetKg =
      typeof client.target_weight_kg === "number" && client.target_weight_kg > 0
        ? client.target_weight_kg
        : null;
    const delta =
      first && latest && asc.length >= 2
        ? Math.round((latest.weight_kg - first.weight_kg) * 10) / 10
        : null;
    const remaining =
      currentKg !== null && targetKg !== null
        ? Math.round((currentKg - targetKg) * 10) / 10
        : null;

    let svg: {
      width: number;
      height: number;
      padLeft: number;
      padRight: number;
      points: Array<{ x: number; y: number; kg: number; date: string; id: string }>;
      path: string;
      targetY: number | null;
      minLabel: string;
      maxLabel: string;
    } | null = null;

    if (asc.length > 0) {
      const width = 520;
      const height = 128;
      const padLeft = 40;
      const padRight = 18;
      const padTop = 16;
      const padBottom = 24;
      const innerW = width - padLeft - padRight;
      const innerH = height - padTop - padBottom;

      const vals = asc.map((l) => l.weight_kg);
      if (targetKg !== null) vals.push(targetKg);
      const minV = Math.min(...vals);
      const maxV = Math.max(...vals);
      const spread = Math.max(2, maxV - minV);
      const domMin = Math.floor((minV - spread * 0.2) * 2) / 2;
      const domMax = Math.ceil((maxV + spread * 0.2) * 2) / 2;
      const range = Math.max(1, domMax - domMin);

      const toY = (v: number) => padTop + ((domMax - v) / range) * innerH;
      const toX = (i: number) =>
        asc.length === 1
          ? padLeft + innerW / 2
          : padLeft + (i / (asc.length - 1)) * innerW;

      const points = asc.map((l, i) => ({
        id: l.id,
        x: toX(i),
        y: toY(l.weight_kg),
        kg: l.weight_kg,
        date: formatShortDate(l.logged_at),
      }));

      const path = points
        .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(" ");

      svg = {
        width,
        height,
        padLeft,
        padRight,
        points,
        path,
        targetY: targetKg !== null ? toY(targetKg) : null,
        minLabel: domMin.toFixed(1),
        maxLabel: domMax.toFixed(1),
      };
    }

    return {
      firstKg: first?.weight_kg ?? null,
      currentKg,
      targetKg,
      delta,
      remaining,
      svg,
    };
  }, [weightLogs, client.weight_kg, client.target_weight_kg]);

  const allergies = normalizeStringArray(client.allergies);
  const dietaryTags = normalizeStringArray(client.dietary_tags);
  const waterGoal = client.daily_water_goal_ml ?? DEFAULT_DAILY_WATER_GOAL_ML;
  const recentMeals = meals.slice(0, 8);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="clinic-report-modal-title"
      className="clinical-report-backdrop fixed inset-0 z-50 flex items-center justify-center bg-[#18221D]/55 p-2 backdrop-blur-[2px] sm:p-5"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="clinical-report-shell flex max-h-[94vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-[#E5E1D8] bg-[#F7F5F0] shadow-2xl">
        {/* Modal Üst Aksiyon Barı (Baskıda gizlenir) */}
        <div className="print-hide flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E1D8] bg-white px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-xl text-white"
              style={{ backgroundColor: accent }}
            >
              <FileText size={17} />
            </div>
            <div>
              <h2
                id="clinic-report-modal-title"
                className="font-display text-base font-semibold text-[#18221D]"
              >
                Klinik Özet Raporu Önizlemesi (A4 PDF)
              </h2>
              <p className="text-[11px] text-[#5B6861]">
                Tarayıcı yazdırma penceresinden &quot;PDF olarak kaydet&quot;
                seçebilirsiniz.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              style={{ backgroundColor: accent }}
              className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:opacity-95"
            >
              <Printer size={14} />
              PDF Olarak Kaydet / Yazdır
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="rounded-xl p-2 text-[#6B7871] transition hover:bg-[#F7F5F0] hover:text-[#18221D]"
            >
              <X size={19} />
            </button>
          </div>
        </div>

        {/* Kaydırılabilir A4 Rapor Kağıdı */}
        <div className="clinical-report-scroll flex-1 overflow-y-auto p-4 sm:p-6">
          <article
            id="clinical-report-printable"
            className="mx-auto max-w-[794px] space-y-5 rounded-2xl border border-[#E5E1D8] bg-white p-6 text-[#18221D] shadow-sm sm:p-8"
          >
            {/* 1. ÜST ANTET */}
            <header
              className="print-avoid-break flex flex-wrap items-start justify-between gap-4 border-b-2 pb-5"
              style={{ borderColor: accent }}
            >
              <div className="flex items-center gap-3.5">
                <div
                  className="flex h-12 w-12 items-center justify-center rounded-2xl text-white"
                  style={{ backgroundColor: accent }}
                >
                  <Leaf size={23} />
                </div>
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#0F5132]">
                    Klinik Beslenme &amp; HITL Karar Destek Karne Raporu
                  </p>
                  <h1 className="font-display text-2xl font-semibold tracking-tight text-[#18221D]">
                    {clinic.name}
                  </h1>
                  <p className="mt-0.5 font-mono text-[11px] text-[#5B6861]">
                    Klinik Davet Kodu: <strong>{clinic.access_code}</strong>
                  </p>
                </div>
              </div>

              <div className="text-right text-xs">
                <div className="font-semibold text-[#18221D]">
                  Rapor Tarihi: {reportDate}
                </div>
                <span className="mt-1 inline-flex items-center gap-1 rounded-full border border-[#E5E1D8] bg-[#F7F5F0] px-2.5 py-0.5 text-[10px] font-semibold text-[#4D5A53]">
                  <ShieldCheck size={11} className="text-[#0F5132]" />
                  Gizli Klinik Belge · Kişiye Özel
                </span>
              </div>
            </header>

            {/* 2. DANIŞAN KLİNİK PROFİLİ */}
            <section className="print-avoid-break rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wider text-[#5B6861]">
                    Danışan Klinik Profili
                  </div>
                  <h2 className="font-display mt-0.5 text-xl font-semibold text-[#18221D]">
                    {client.full_name}
                  </h2>
                  <p className="mt-1 font-mono text-xs text-[#4D5A53]">
                    {client.age != null ? `${client.age} yaş` : "Yaş —"} ·{" "}
                    {client.biological_sex && SEX_LABEL[client.biological_sex]
                      ? SEX_LABEL[client.biological_sex]
                      : "Cinsiyet —"}{" "}
                    · {client.height_cm != null ? `${client.height_cm} cm` : "Boy —"}{" "}
                    · Mevcut:{" "}
                    <strong>
                      {weightSummary.currentKg != null
                        ? `${weightSummary.currentKg} kg`
                        : "—"}
                    </strong>{" "}
                    → Hedef:{" "}
                    <strong>
                      {weightSummary.targetKg != null
                        ? `${weightSummary.targetKg} kg`
                        : "—"}
                    </strong>
                  </p>
                </div>

                {client.primary_goal && (
                  <span
                    className="rounded-full px-3 py-1 text-xs font-semibold text-white"
                    style={{ backgroundColor: accent }}
                  >
                    Ana Hedef: {client.primary_goal}
                  </span>
                )}
              </div>

              {(allergies.length > 0 || dietaryTags.length > 0) && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {allergies.map((item) => (
                    <span
                      key={item}
                      className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-800"
                    >
                      <AlertTriangle size={11} />
                      Kesin Alerji: {item}
                    </span>
                  ))}
                  {dietaryTags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded-full border border-[#E5E1D8] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#3E4C45]"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              )}

              {client.weekly_focus_note && (
                <div className="mt-3 rounded-xl border border-[#0F5132]/20 bg-white px-3.5 py-2.5 text-xs text-[#24342C]">
                  <strong className="font-semibold text-[#0F5132]">
                    Diyetisyenin Haftalık Odak Notu:{" "}
                  </strong>
                  {client.weekly_focus_note}
                </div>
              )}
            </section>

            {/* 3. BESLENME & SU UYUMU */}
            <section className="print-avoid-break grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-[#E5E1D8] p-4">
                <div className="flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-[#5B6861]">
                  <span>Günlük Beslenme Uyumu</span>
                  <span className="font-mono font-medium">
                    {latestDaySummary.label}
                  </span>
                </div>

                <div className="mt-2.5 flex items-baseline gap-1.5 font-mono">
                  <span className="text-2xl font-semibold text-[#18221D]">
                    {latestDaySummary.calories}
                  </span>
                  <span className="text-xs text-[#5B6861]">
                    / {client.target_calories ?? "—"} kcal
                  </span>
                </div>

                <div className="mt-3 grid grid-cols-3 gap-2 text-center font-mono text-xs">
                  <div className="rounded-xl bg-[#FAFAF8] p-2">
                    <div className="font-semibold text-[#18221D]">
                      {latestDaySummary.protein} / {client.target_protein ?? "—"}g
                    </div>
                    <div className="font-sans text-[10px] text-[#5B6861]">
                      Protein
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#FAFAF8] p-2">
                    <div className="font-semibold text-[#18221D]">
                      {latestDaySummary.carbs} / {client.target_carbs ?? "—"}g
                    </div>
                    <div className="font-sans text-[10px] text-[#5B6861]">
                      Karbonhidrat
                    </div>
                  </div>
                  <div className="rounded-xl bg-[#FAFAF8] p-2">
                    <div className="font-semibold text-[#18221D]">
                      {latestDaySummary.fat} / {client.target_fat ?? "—"}g
                    </div>
                    <div className="font-sans text-[10px] text-[#5B6861]">
                      Yağ
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-2xl border border-[#E5E1D8] p-4">
                <div>
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-800">
                    <Droplets size={13} className="text-sky-600" />
                    Bugünkü Su Uyumu
                  </div>
                  <div className="mt-2 flex items-baseline justify-between font-mono">
                    <span className="text-2xl font-semibold text-[#18221D]">
                      {todayWaterMl.toLocaleString("tr-TR")}{" "}
                      <span className="text-xs font-medium text-[#5B6861]">
                        / {waterGoal.toLocaleString("tr-TR")} ml
                      </span>
                    </span>
                    <span className="text-xs font-semibold text-sky-800">
                      %{Math.min(100, Math.round((todayWaterMl / waterGoal) * 100))}
                    </span>
                  </div>
                  <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-sky-100">
                    <div
                      className="h-full rounded-full bg-sky-500"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round((todayWaterMl / waterGoal) * 100)
                        )}%`,
                      }}
                    />
                  </div>
                </div>

                {/* HITL Kalibrasyon Özeti */}
                <div className="mt-3 border-t border-[#EFECE4] pt-2.5 text-[11px] text-[#5B6861]">
                  <span className="font-semibold text-[#18221D]">
                    Klinik HITL Kalibrasyon:{" "}
                  </span>
                  <span className="font-mono">
                    {calibrationMetrics.calibratedCount} onaylı · Ort. Sapma{" "}
                    {calibrationMetrics.avgDeltaPercent !== null
                      ? `%${calibrationMetrics.avgDeltaPercent.toFixed(1)}`
                      : "—"}
                    {calibrationMetrics.avgMaeKcal !== null
                      ? ` (${calibrationMetrics.avgMaeKcal} kcal MAE)`
                      : ""}
                  </span>
                </div>
              </div>
            </section>

            {/* 4. KİLO İLERLEME ÖZETİ & KOMPAKT SVG GRAFİK */}
            <section className="print-avoid-break rounded-2xl border border-[#E5E1D8] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#4D5A53]">
                  <Scale size={14} style={{ color: accent }} />
                  Kilo İlerleme Özeti
                </h3>
                <div className="flex flex-wrap gap-3 font-mono text-xs text-[#4D5A53]">
                  <span>
                    Başlangıç:{" "}
                    <strong>
                      {weightSummary.firstKg !== null
                        ? `${weightSummary.firstKg.toFixed(1)} kg`
                        : "—"}
                    </strong>
                  </span>
                  <span>
                    Son:{" "}
                    <strong>
                      {weightSummary.currentKg !== null
                        ? `${weightSummary.currentKg.toFixed(1)} kg`
                        : "—"}
                    </strong>
                  </span>
                  <span>
                    Değişim:{" "}
                    <strong>
                      {weightSummary.delta !== null
                        ? `${weightSummary.delta > 0 ? "+" : ""}${weightSummary.delta.toFixed(1)} kg`
                        : "İlk ölçüm"}
                    </strong>
                  </span>
                  <span>
                    Hedefe Kalan:{" "}
                    <strong>
                      {weightSummary.remaining !== null
                        ? `${Math.abs(weightSummary.remaining).toFixed(1)} kg`
                        : "—"}
                    </strong>
                  </span>
                </div>
              </div>

              {weightSummary.svg && (
                <div className="mt-3 rounded-xl bg-[#FAFAF8] p-2">
                  <svg
                    viewBox={`0 0 ${weightSummary.svg.width} ${weightSummary.svg.height}`}
                    className="h-32 w-full"
                    role="img"
                    aria-label="Kilo ilerleme grafiği"
                  >
                    <line
                      x1={weightSummary.svg.padLeft}
                      y1={16}
                      x2={weightSummary.svg.width - weightSummary.svg.padRight}
                      y2={16}
                      stroke="#E5E1D8"
                      strokeWidth="1"
                    />
                    <line
                      x1={weightSummary.svg.padLeft}
                      y1={weightSummary.svg.height - 24}
                      x2={weightSummary.svg.width - weightSummary.svg.padRight}
                      y2={weightSummary.svg.height - 24}
                      stroke="#E5E1D8"
                      strokeWidth="1"
                    />
                    <text
                      x={weightSummary.svg.padLeft - 6}
                      y={19}
                      textAnchor="end"
                      className="fill-[#6B7871] font-mono text-[9px]"
                    >
                      {weightSummary.svg.maxLabel}
                    </text>
                    <text
                      x={weightSummary.svg.padLeft - 6}
                      y={weightSummary.svg.height - 21}
                      textAnchor="end"
                      className="fill-[#6B7871] font-mono text-[9px]"
                    >
                      {weightSummary.svg.minLabel}
                    </text>

                    {weightSummary.svg.targetY !== null &&
                      weightSummary.targetKg !== null && (
                        <g>
                          <line
                            x1={weightSummary.svg.padLeft}
                            y1={weightSummary.svg.targetY}
                            x2={
                              weightSummary.svg.width -
                              weightSummary.svg.padRight
                            }
                            y2={weightSummary.svg.targetY}
                            stroke="#D97706"
                            strokeWidth="1.2"
                            strokeDasharray="4 3"
                          />
                          <text
                            x={
                              weightSummary.svg.width -
                              weightSummary.svg.padRight
                            }
                            y={Math.max(11, weightSummary.svg.targetY - 4)}
                            textAnchor="end"
                            className="fill-amber-700 font-mono text-[9px] font-semibold"
                          >
                            Hedef {weightSummary.targetKg.toFixed(1)} kg
                          </text>
                        </g>
                      )}

                    {weightSummary.svg.points.length >= 2 && (
                      <path
                        d={weightSummary.svg.path}
                        fill="none"
                        stroke={accent}
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {weightSummary.svg.points.map((p, idx) => (
                      <g key={p.id}>
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={
                            idx === weightSummary.svg!.points.length - 1
                              ? 4.5
                              : 3
                          }
                          fill={
                            idx === weightSummary.svg!.points.length - 1
                              ? accent
                              : "#FFFFFF"
                          }
                          stroke={accent}
                          strokeWidth="1.8"
                        />
                        <text
                          x={p.x}
                          y={weightSummary.svg!.height - 7}
                          textAnchor="middle"
                          className="fill-[#6B7871] font-mono text-[9px]"
                        >
                          {p.date}
                        </text>
                      </g>
                    ))}
                  </svg>
                </div>
              )}
            </section>

            {/* 5. 10 KLİNİK MİKRO BESİN TABLOSU */}
            <section className="print-avoid-break rounded-2xl border border-[#E5E1D8] p-4">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#4D5A53]">
                  10 Klinik Mikro Besin Profili ({latestDaySummary.label})
                </h3>
                <span className="text-[10px] font-semibold text-[#6B7871]">
                  {rda.usedDefaultProfile
                    ? "Yetişkin Referans RDA"
                    : "Antropometrik RDA"}
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E1D8] text-[10px] uppercase tracking-wider text-[#5B6861]">
                      <th className="py-1.5 pr-2 font-semibold">Gösterge</th>
                      <th className="py-1.5 px-2 font-semibold">Tahmini Alım</th>
                      <th className="py-1.5 px-2 font-semibold">Günlük Hedef</th>
                      <th className="py-1.5 px-2 font-semibold">Karşılama</th>
                      <th className="py-1.5 pl-2 font-semibold">Durum</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE4]">
                    {ALL_MICRONUTRIENT_KEYS.map((key) => {
                      const edu = MICRONUTRIENT_EDUCATION[key];
                      const intake = microTotals[key];
                      const target = rda[key];
                      const pct =
                        target > 0 ? Math.round((intake / target) * 100) : 0;
                      const status = getMicroStatus(pct, edu.isUpperLimit);

                      return (
                        <tr key={key}>
                          <td className="py-1.5 pr-2 font-medium text-[#18221D]">
                            {edu.label}
                          </td>
                          <td className="py-1.5 px-2 font-mono text-[#18221D]">
                            {formatNutrientAmount(intake, edu.unit)} {edu.unit}
                          </td>
                          <td className="py-1.5 px-2 font-mono text-[#5B6861]">
                            {edu.isUpperLimit ? "≤ " : ""}
                            {formatNutrientAmount(target, edu.unit)} {edu.unit}
                          </td>
                          <td className="py-1.5 px-2 font-mono font-semibold text-[#18221D]">
                            %{pct}
                          </td>
                          <td className="py-1.5 pl-2">
                            <span
                              className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${status.className}`}
                            >
                              {status.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* 6. SON 8 ÖĞÜN & UZMAN KALİBRASYON NOTLARI */}
            <section className="print-avoid-break rounded-2xl border border-[#E5E1D8] p-4">
              <h3 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-[#4D5A53]">
                Son Öğünler &amp; Uzman Kalibrasyon Notları (Son {recentMeals.length})
              </h3>

              {recentMeals.length === 0 ? (
                <p className="text-xs text-[#6B7871]">
                  Henüz kayıtlı öğün bulunmuyor.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E1D8] text-[10px] uppercase tracking-wider text-[#5B6861]">
                        <th className="py-1.5 pr-2 font-semibold">Tarih</th>
                        <th className="py-1.5 px-2 font-semibold">Öğün</th>
                        <th className="py-1.5 px-2 font-semibold">Kalori</th>
                        <th className="py-1.5 px-2 font-semibold">Durum</th>
                        <th className="py-1.5 pl-2 font-semibold">
                          Diyetisyen Notu
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFECE4]">
                      {recentMeals.map((m) => {
                        const st = normalizeReviewStatus(m.review_status);
                        const statusText =
                          st === "calibrated"
                            ? "Kalibre Edildi"
                            : st === "verified" || st === "approved"
                              ? "Onaylandı"
                              : "Bekliyor";
                        const dish = m.ai_analysis_raw?.dish_name ?? "Öğün";
                        const note =
                          m.clinician_note ??
                          m.ai_analysis_raw?.clinician_note ??
                          "—";
                        return (
                          <tr key={m.id}>
                            <td className="whitespace-nowrap py-1.5 pr-2 font-mono text-[11px] text-[#5B6861]">
                              {formatShortDate(m.created_at)}
                            </td>
                            <td className="py-1.5 px-2">
                              <div className="font-semibold text-[#18221D]">
                                {dish}
                              </div>
                              <div className="text-[10px] text-[#6B7871]">
                                {MEAL_TYPE_LABEL[m.meal_type] ?? m.meal_type}
                                {m.meal_context ? ` · ${m.meal_context}` : ""}
                              </div>
                            </td>
                            <td className="whitespace-nowrap py-1.5 px-2 font-mono font-semibold text-[#18221D]">
                              {getEffectiveMealKcal(m)} kcal
                            </td>
                            <td className="whitespace-nowrap py-1.5 px-2">
                              <span
                                className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  st === "calibrated"
                                    ? "bg-emerald-100 text-emerald-900"
                                    : st === "verified" || st === "approved"
                                      ? "bg-[#0F5132]/12 text-[#0F5132]"
                                      : "bg-amber-100 text-amber-900"
                                }`}
                              >
                                {statusText}
                              </span>
                            </td>
                            <td className="py-1.5 pl-2 text-[11px] text-[#4D5A53]">
                              {note}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* 7. ALT BİLGİ (CDSS & KVKK) */}
            <footer className="print-avoid-break rounded-2xl border border-[#18221D] bg-[#18221D] p-4 text-[11px] leading-relaxed text-[#E5E1D8]">
              <div className="flex items-start gap-2.5">
                <FlaskConical
                  size={15}
                  className="mt-0.5 shrink-0 text-amber-300"
                />
                <div className="space-y-1">
                  <p className="font-bold uppercase tracking-wider text-amber-300">
                    Klinik Karar Destek (CDSS) &amp; KVKK Gizlilik Beyanı
                  </p>
                  <p className="text-white">{EXACT_CLINICAL_BOUNDARY_NOTE}</p>
                  <p className="text-[#C7CFCB]">
                    Bu belge 6698 sayılı KVKK kapsamında yalnızca ilgili danışan
                    ve sorumlu klinik uzmanı için üretilmiştir; yetkisiz üçüncü
                    kişilerle paylaşılmamalıdır.
                  </p>
                </div>
              </div>
            </footer>
          </article>
        </div>
      </div>
    </div>
  );
}

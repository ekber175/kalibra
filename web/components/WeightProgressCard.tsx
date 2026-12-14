"use client";

import { useMemo, useState } from "react";
import {
  Loader2,
  Plus,
  Scale,
  Target,
  Trash2,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { ClientWeightLog } from "@/lib/types";

type Props = {
  weightLogs: ClientWeightLog[];
  currentWeightKg?: number | null;
  targetWeightKg?: number | null;
  accent: string;
  onAddWeight: (input: {
    weight_kg: number;
    note: string | null;
  }) => Promise<string | null>;
  onDeleteWeight: (logId: string) => Promise<string | null>;
};

function formatKg(value: number): string {
  return `${(Math.round(value * 10) / 10).toFixed(1)} kg`;
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("tr-TR", {
    day: "numeric",
    month: "short",
  });
}

export default function WeightProgressCard({
  weightLogs,
  currentWeightKg,
  targetWeightKg,
  accent,
  onAddWeight,
  onDeleteWeight,
}: Props) {
  const [formOpen, setFormOpen] = useState(false);
  const [weightInput, setWeightInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sortedAsc = useMemo(() => {
    return [...weightLogs].sort(
      (a, b) =>
        new Date(a.logged_at).getTime() - new Date(b.logged_at).getTime()
    );
  }, [weightLogs]);

  const sortedDesc = useMemo(() => [...sortedAsc].reverse(), [sortedAsc]);

  const firstLog = sortedAsc[0] ?? null;
  const latestLog = sortedAsc[sortedAsc.length - 1] ?? null;

  const latestWeight =
    latestLog?.weight_kg ??
    (typeof currentWeightKg === "number" && Number.isFinite(currentWeightKg)
      ? currentWeightKg
      : null);

  const deltaFromStart =
    firstLog && latestLog && sortedAsc.length >= 2
      ? Math.round((latestLog.weight_kg - firstLog.weight_kg) * 10) / 10
      : null;

  const hasTarget =
    typeof targetWeightKg === "number" &&
    Number.isFinite(targetWeightKg) &&
    targetWeightKg > 0;

  const remainingToTarget =
    latestWeight !== null && hasTarget
      ? Math.round((latestWeight - targetWeightKg!) * 10) / 10
      : null;

  // SVG Grafik koordinat hesaplama
  const chartData = useMemo(() => {
    if (sortedAsc.length === 0) return null;

    const width = 560;
    const height = 186;
    const padLeft = 46;
    const padRight = 22;
    const padTop = 20;
    const padBottom = 30;
    const innerW = width - padLeft - padRight;
    const innerH = height - padTop - padBottom;

    const values = sortedAsc.map((l) => l.weight_kg);
    if (hasTarget) values.push(targetWeightKg!);

    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const spread = Math.max(2, rawMax - rawMin);
    const domainMin = Math.floor((rawMin - spread * 0.2) * 2) / 2;
    const domainMax = Math.ceil((rawMax + spread * 0.2) * 2) / 2;
    const range = Math.max(1, domainMax - domainMin);

    const toY = (val: number) =>
      padTop + ((domainMax - val) / range) * innerH;
    const toX = (idx: number) =>
      sortedAsc.length === 1
        ? padLeft + innerW / 2
        : padLeft + (idx / (sortedAsc.length - 1)) * innerW;

    const points = sortedAsc.map((log, idx) => ({
      log,
      x: toX(idx),
      y: toY(log.weight_kg),
    }));

    const linePath = points
      .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
      .join(" ");

    const areaPath =
      points.length >= 2
        ? `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(
            padTop + innerH
          ).toFixed(1)} L ${points[0].x.toFixed(1)} ${(padTop + innerH).toFixed(
            1
          )} Z`
        : null;

    const yTicks = [
      domainMax,
      domainMin + range / 2,
      domainMin,
    ].map((val) => ({
      value: Math.round(val * 10) / 10,
      y: toY(val),
    }));

    const targetY = hasTarget ? toY(targetWeightKg!) : null;

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      innerH,
      points,
      linePath,
      areaPath,
      yTicks,
      targetY,
    };
  }, [sortedAsc, hasTarget, targetWeightKg]);

  async function handleSubmitWeight(e: React.FormEvent) {
    e.preventDefault();
    const parsed = Number(weightInput.trim().replace(",", "."));
    if (!Number.isFinite(parsed) || parsed < 20 || parsed > 350) {
      setError("Lütfen 20–350 kg arasında geçerli bir tartım girin.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const errMsg = await onAddWeight({
        weight_kg: Math.round(parsed * 10) / 10,
        note: noteInput.trim() ? noteInput.trim().slice(0, 120) : null,
      });
      if (errMsg) {
        setError(errMsg);
        return;
      }
      setWeightInput("");
      setNoteInput("");
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteLog(logId: string) {
    if (deletingId) return;
    setDeletingId(logId);
    setError(null);
    try {
      const errMsg = await onDeleteWeight(logId);
      if (errMsg) {
        setError(errMsg);
        return;
      }
      setConfirmDeleteId(null);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section
      aria-label="Kilo ve Hedef İlerleme Grafiği"
      className="rounded-3xl border border-[#E5E1D8] bg-white p-5 shadow-2xs sm:p-6"
    >
      {/* Üst Başlık & Tartım Ekle Butonu */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#5B6861]">
            <Scale size={13} style={{ color: accent }} />
            Kilo &amp; Hedef Takibi
          </span>
          <h3 className="font-display mt-1 text-lg font-semibold tracking-tight text-[#18221D]">
            Kilo İlerleme Grafiği
          </h3>
        </div>

        <button
          type="button"
          onClick={() => {
            setFormOpen((prev) => !prev);
            setError(null);
            if (!weightInput && latestWeight !== null) {
              setWeightInput(String(latestWeight));
            }
          }}
          style={{ backgroundColor: formOpen ? "#18221D" : accent }}
          className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white shadow-2xs transition hover:opacity-92"
        >
          <Plus size={14} />
          {formOpen ? "Formu Kapat" : "Tartım Ekle"}
        </button>
      </div>

      {/* 3 Özet Metrik Kartı */}
      <div className="mt-4 grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] px-3 py-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[#5B6861]">
            Son Tartım
          </div>
          <div className="mt-1 font-mono text-base font-semibold text-[#18221D] sm:text-lg">
            {latestWeight !== null ? formatKg(latestWeight) : "—"}
          </div>
        </div>

        <div className="rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] px-3 py-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-[#5B6861]">
            Başlangıca Göre
          </div>
          <div
            className={`mt-1 flex items-center gap-1 font-mono text-base font-semibold sm:text-lg ${
              deltaFromStart === null
                ? "text-[#6B7871]"
                : deltaFromStart < 0
                  ? "text-[#0F5132]"
                  : deltaFromStart > 0
                    ? "text-amber-700"
                    : "text-[#18221D]"
            }`}
          >
            {deltaFromStart !== null && deltaFromStart < 0 && (
              <TrendingDown size={15} />
            )}
            {deltaFromStart !== null && deltaFromStart > 0 && (
              <TrendingUp size={15} />
            )}
            <span>
              {deltaFromStart !== null
                ? `${deltaFromStart > 0 ? "+" : ""}${deltaFromStart.toFixed(1)} kg`
                : "İlk ölçüm"}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] px-3 py-2.5">
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-[#5B6861]">
            <Target size={11} style={{ color: accent }} />
            Hedefe Kalan
          </div>
          <div className="mt-1 font-mono text-base font-semibold text-[#18221D] sm:text-lg">
            {remainingToTarget !== null ? (
              Math.abs(remainingToTarget) < 0.05 ? (
                <span className="text-[#0F5132]">Hedefe ulaşıldı</span>
              ) : (
                `${Math.abs(remainingToTarget).toFixed(1)} kg`
              )
            ) : (
              <span className="text-xs font-medium text-[#7D8882]">
                Belirlenmedi
              </span>
            )}
          </div>
          {hasTarget && (
            <div className="font-mono text-[10px] text-[#6B7871]">
              Hedef: {formatKg(targetWeightKg!)}
            </div>
          )}
        </div>
      </div>

      {/* Inline Tartım Ekleme Formu */}
      {formOpen && (
        <form
          onSubmit={handleSubmitWeight}
          className="mt-4 rounded-2xl border border-[#0F5132]/20 bg-[#F7F5F0] p-3.5"
        >
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[130px_1fr_auto]">
            <input
              type="number"
              min={20}
              max={350}
              step={0.1}
              required
              disabled={saving}
              value={weightInput}
              onChange={(e) => setWeightInput(e.target.value)}
              placeholder="76.5 kg"
              className="rounded-xl border border-[#E5E1D8] bg-white px-3 py-2 font-mono text-sm font-semibold text-[#18221D] outline-none focus:border-[#0F5132]"
            />
            <input
              type="text"
              maxLength={120}
              disabled={saving}
              value={noteInput}
              onChange={(e) => setNoteInput(e.target.value)}
              placeholder="Kısa not (opsiyonel, ör. Sabah aç karnına)"
              className="rounded-xl border border-[#E5E1D8] bg-white px-3 py-2 text-xs text-[#18221D] outline-none focus:border-[#0F5132]"
            />
            <button
              type="submit"
              disabled={saving}
              style={{ backgroundColor: accent }}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white transition hover:opacity-92 disabled:opacity-60"
            >
              {saving && <Loader2 size={13} className="animate-spin" />}
              Kaydet
            </button>
          </div>
        </form>
      )}

      {error && (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-800"
        >
          {error}
        </p>
      )}

      {/* İnce SVG Çizgi Grafiği */}
      <div className="mt-4 rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-3">
        {chartData ? (
          <svg
            viewBox={`0 0 ${chartData.width} ${chartData.height}`}
            className="h-44 w-full overflow-visible"
            role="img"
            aria-label="Kilo değişim çizgi grafiği"
          >
            <defs>
              <linearGradient
                id="weightAreaGrad"
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor={accent} stopOpacity="0.18" />
                <stop offset="100%" stopColor={accent} stopOpacity="0.0" />
              </linearGradient>
            </defs>

            {/* Yatay Kılavuz Çizgileri ve Y Ekseni Etiketleri */}
            {chartData.yTicks.map((tick, idx) => (
              <g key={idx}>
                <line
                  x1={chartData.padLeft}
                  y1={tick.y}
                  x2={chartData.width - chartData.padRight}
                  y2={tick.y}
                  stroke="#E5E1D8"
                  strokeWidth="1"
                />
                <text
                  x={chartData.padLeft - 8}
                  y={tick.y + 3.5}
                  textAnchor="end"
                  className="fill-[#6B7871] font-mono text-[10px]"
                >
                  {tick.value.toFixed(1)}
                </text>
              </g>
            ))}

            {/* Hedef Kilo Kesikli Referans Çizgisi */}
            {chartData.targetY !== null && hasTarget && (
              <g>
                <line
                  x1={chartData.padLeft}
                  y1={chartData.targetY}
                  x2={chartData.width - chartData.padRight}
                  y2={chartData.targetY}
                  stroke="#D97706"
                  strokeWidth="1.5"
                  strokeDasharray="5 4"
                />
                <text
                  x={chartData.width - chartData.padRight}
                  y={Math.max(12, chartData.targetY - 5)}
                  textAnchor="end"
                  className="fill-amber-700 font-mono text-[10px] font-semibold"
                >
                  Hedef {targetWeightKg!.toFixed(1)} kg
                </text>
              </g>
            )}

            {/* Alan Dolgusu */}
            {chartData.areaPath && (
              <path d={chartData.areaPath} fill="url(#weightAreaGrad)" />
            )}

            {/* Ana Çizgi */}
            {chartData.points.length >= 2 && (
              <path
                d={chartData.linePath}
                fill="none"
                stroke={accent}
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Veri Noktaları & X Ekseni Tarihleri */}
            {chartData.points.map((pt, idx) => {
              const isLatest = idx === chartData.points.length - 1;
              const showDate =
                chartData.points.length <= 6 ||
                idx === 0 ||
                isLatest ||
                idx === Math.floor(chartData.points.length / 2);

              return (
                <g key={pt.log.id}>
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isLatest ? 5.5 : 3.8}
                    fill={isLatest ? accent : "#FFFFFF"}
                    stroke={accent}
                    strokeWidth={isLatest ? 2.5 : 2}
                  />
                  {isLatest && (
                    <text
                      x={pt.x}
                      y={Math.max(13, pt.y - 10)}
                      textAnchor="middle"
                      className="fill-[#18221D] font-mono text-[10px] font-semibold"
                    >
                      {pt.log.weight_kg.toFixed(1)}
                    </text>
                  )}
                  {showDate && (
                    <text
                      x={pt.x}
                      y={chartData.height - 8}
                      textAnchor="middle"
                      className="fill-[#6B7871] font-mono text-[10px]"
                    >
                      {formatShortDate(pt.log.logged_at)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        ) : (
          <div className="py-8 text-center text-xs text-[#6B7871]">
            Henüz tartım kaydı yok. İlk tartımı eklediğinizde kilo ilerleme
            grafiği burada oluşur.
          </div>
        )}
      </div>

      {/* Son Tartımlar Listesi + Onaylı Silme */}
      {sortedDesc.length > 0 && (
        <div className="mt-4">
          <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[#5B6861]">
            <span>Son Tartımlar</span>
            <span className="font-mono">{sortedDesc.length} kayıt</span>
          </div>
          <ul className="divide-y divide-[#EFECE4] rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8]">
            {sortedDesc.slice(0, 5).map((log) => (
              <li
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono font-semibold text-[#18221D]">
                    {formatKg(log.weight_kg)}
                  </span>
                  <span className="font-mono text-[11px] text-[#6B7871]">
                    {formatShortDate(log.logged_at)}
                  </span>
                  {log.note && (
                    <span className="text-[11px] text-[#4D5A53]">
                      · {log.note}
                    </span>
                  )}
                </div>

                {confirmDeleteId === log.id ? (
                  <div className="inline-flex items-center gap-1 text-[11px]">
                    <button
                      type="button"
                      disabled={deletingId === log.id}
                      onClick={() => void handleDeleteLog(log.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2 py-0.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                    >
                      {deletingId === log.id && (
                        <Loader2 size={10} className="animate-spin" />
                      )}
                      Sil
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === log.id}
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded-lg border border-[#E5E1D8] bg-white px-2 py-0.5 font-semibold text-[#4D5A53]"
                    >
                      Vazgeç
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(log.id)}
                    aria-label="Tartım kaydını sil"
                    className="rounded-lg p-1 text-[#7D8882] transition hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

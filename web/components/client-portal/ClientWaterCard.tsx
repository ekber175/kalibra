"use client";

import { useState } from "react";
import { Droplets, Loader2, Minus, Plus } from "lucide-react";
import { DEFAULT_DAILY_WATER_GOAL_ML } from "@/lib/personalization";

type Props = {
  amountMl: number;
  goalMl?: number | null;
  accent: string;
  onAdjustWater: (deltaMl: number) => Promise<void>;
};

export default function ClientWaterCard({
  amountMl,
  goalMl,
  accent,
  onAdjustWater,
}: Props) {
  const [updating, setUpdating] = useState(false);

  const resolvedGoal =
    typeof goalMl === "number" && Number.isFinite(goalMl) && goalMl >= 500
      ? Math.round(goalMl)
      : DEFAULT_DAILY_WATER_GOAL_ML;

  const safeAmount = Math.max(0, Math.round(amountMl));
  const percent = Math.min(
    100,
    Math.round((safeAmount / resolvedGoal) * 100)
  );
  const remainingMl = Math.max(0, resolvedGoal - safeAmount);
  const glasses = Math.round((safeAmount / 250) * 10) / 10;

  async function handleStep(delta: number) {
    if (updating) return;
    if (delta < 0 && safeAmount <= 0) return;
    setUpdating(true);
    try {
      await onAdjustWater(delta);
    } finally {
      setUpdating(false);
    }
  }

  return (
    <section
      aria-label="Günlük Su Takibi"
      className="rounded-3xl border border-[#E5E1D8] bg-white p-5 shadow-2xs sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-sky-700">
            <Droplets size={13} className="text-sky-600" />
            Günlük Su Takibi
          </span>
          <div className="mt-1 flex items-baseline gap-1.5 font-mono">
            <span className="text-2xl font-semibold tracking-tight text-[#18221D]">
              {safeAmount.toLocaleString("tr-TR")}
            </span>
            <span className="text-xs font-medium text-[#5B6861]">
              / {resolvedGoal.toLocaleString("tr-TR")} ml
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={updating || safeAmount <= 0}
            onClick={() => void handleStep(-250)}
            aria-label="250 ml azalt"
            className="inline-flex items-center gap-1 rounded-xl border border-[#E5E1D8] bg-[#FAFAF8] px-3 py-2 font-mono text-xs font-semibold text-[#4D5A53] transition hover:border-[#CBC5B8] hover:bg-[#F7F5F0] disabled:opacity-45"
          >
            <Minus size={13} />
            250 ml
          </button>
          <button
            type="button"
            disabled={updating}
            onClick={() => void handleStep(250)}
            style={{ backgroundColor: accent }}
            className="inline-flex items-center gap-1 rounded-xl px-3.5 py-2 font-mono text-xs font-semibold text-white shadow-2xs transition hover:opacity-92 disabled:opacity-60"
          >
            {updating ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Plus size={13} />
            )}
            250 ml
          </button>
        </div>
      </div>

      <div
        role="progressbar"
        aria-valuenow={percent}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Günlük su hedefi ilerlemesi"
        className="mt-3.5 h-2.5 w-full overflow-hidden rounded-full bg-sky-100"
      >
        <div
          className="h-full rounded-full bg-sky-500 transition-all duration-500 ease-out"
          style={{ width: `${percent}%` }}
        />
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#5B6861]">
        <span>
          Yaklaşık{" "}
          <strong className="font-mono font-semibold text-[#18221D]">
            {glasses}
          </strong>{" "}
          su bardağı (250 ml)
        </span>
        <span className="font-mono font-semibold text-sky-800">
          {remainingMl === 0
            ? "Günlük su hedefi tamamlandı!"
            : `Kalan: ${remainingMl.toLocaleString("tr-TR")} ml (%${percent})`}
        </span>
      </div>
    </section>
  );
}

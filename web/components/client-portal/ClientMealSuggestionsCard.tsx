"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Loader2,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import {
  ALL_MICRONUTRIENT_KEYS,
  calculateMicronutrientRDA,
  MICRONUTRIENT_EDUCATION,
  sumDailyMicronutrients,
} from "@/lib/micronutrients";
import {
  getTodayIstanbulDateIso,
  normalizeStringArray,
} from "@/lib/personalization";
import type {
  ClientPortalMeal,
  ClientPortalProfile,
  MealSuggestionsResponse,
  MealType,
  SafeMealSuggestion,
} from "@/lib/types";

type Props = {
  clinicCode: string;
  client: ClientPortalProfile;
  meals: ClientPortalMeal[];
  accent: string;
  onMealAdded: (meal: ClientPortalMeal) => Promise<void> | void;
};

const MEAL_TYPE_OPTIONS: ReadonlyArray<{ value: MealType; label: string }> = [
  { value: "sabah", label: "Sabah" },
  { value: "öğle", label: "Öğle" },
  { value: "akşam", label: "Akşam" },
  { value: "ara", label: "Ara" },
];

const SUGGESTION_STAGES = [
  "Kalan kalori, makro ve 10 mikro besin açığınız hesaplanıyor...",
  "Türk mutfağına uygun pratik aday öğünler oluşturuluyor...",
  "Deterministik alerjen ve beslenme kısıtı kalkanı uygulanıyor...",
] as const;

function getDefaultMealType(): MealType {
  const hour = new Date().getHours();
  if (hour >= 5 && hour < 11) return "sabah";
  if (hour >= 11 && hour < 16) return "öğle";
  if (hour >= 18 || hour < 5) return "akşam";
  return "ara";
}

function formatElapsed(ms: number): string {
  const sec = Math.max(0, ms / 1000);
  const [whole, frac] = sec.toFixed(1).split(".");
  return `${whole.padStart(2, "0")}.${frac} sn`;
}

export default function ClientMealSuggestionsCard({
  clinicCode,
  client,
  meals,
  accent,
  onMealAdded,
}: Props) {
  const abortRef = useRef<AbortController | null>(null);
  const [mealType, setMealType] = useState<MealType>(getDefaultMealType);
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [result, setResult] = useState<MealSuggestionsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [addingIdx, setAddingIdx] = useState<number | null>(null);
  const [addedKeys, setAddedKeys] = useState<Set<string>>(new Set());

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Otomatik kesilmeyen sakin asimptotik ilerleme
  useEffect(() => {
    if (!loading) return;
    const startedAt = performance.now();
    const timer = window.setInterval(() => {
      const elapsed = performance.now() - startedAt;
      setElapsedMs(elapsed);
      const sec = elapsed / 1000;
      const fast = 80 * (1 - Math.exp(-sec / 5.5));
      const tail = 12 * (1 - Math.exp(-sec / 28.0));
      setProgress(Math.min(96, 4 + fast + tail));
    }, 80);
    return () => window.clearInterval(timer);
  }, [loading]);

  // Canlı kalan hedefler & en düşük 3 mikro besin özeti
  const liveSnapshot = useMemo(() => {
    const todayIso = getTodayIstanbulDateIso();
    const todayMeals = meals.filter(
      (m) => getTodayIstanbulDateIso(new Date(m.created_at)) === todayIso
    );

    const consumedCal = todayMeals.reduce(
      (sum, m) => sum + Math.round(m.clinician_kcal ?? m.total_calories ?? 0),
      0
    );
    const consumedProt = todayMeals.reduce(
      (sum, m) => sum + Math.round(m.macros?.protein ?? m.protein ?? 0),
      0
    );

    const remainingCal = Math.max(
      0,
      Math.round(client.target_calories ?? 2000) - consumedCal
    );
    const remainingProt = Math.max(
      0,
      Math.round(client.target_protein ?? 120) - consumedProt
    );

    const rda = calculateMicronutrientRDA(client);
    const dailyMicros = sumDailyMicronutrients(
      todayMeals.map((m) => m.estimated_micronutrients)
    );

    const lowest3 = ALL_MICRONUTRIENT_KEYS.filter(
      (key) => !MICRONUTRIENT_EDUCATION[key].isUpperLimit
    )
      .map((key) => {
        const edu = MICRONUTRIENT_EDUCATION[key];
        const target = rda[key];
        const pct = target > 0 ? Math.round((dailyMicros[key] / target) * 100) : 100;
        return { key, label: edu.label, percent: pct };
      })
      .sort((a, b) => a.percent - b.percent)
      .slice(0, 3);

    return { remainingCal, remainingProt, lowest3 };
  }, [client, meals]);

  const allergies = normalizeStringArray(client.allergies);
  const dietaryTags = normalizeStringArray(client.dietary_tags);
  const activeShieldItems = [
    ...allergies,
    ...dietaryTags.filter((t) => {
      const lower = t.toLocaleLowerCase("tr-TR");
      return lower.includes("vegan") || lower.includes("vejetaryen");
    }),
  ];

  async function handleGenerateSuggestions() {
    if (loading) return;
    setLoading(true);
    setProgress(4);
    setElapsedMs(0);
    setError(null);
    setAddedKeys(new Set());

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/client-portal/meal-suggestions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinicCode,
          clientId: client.id,
          mealType,
        }),
        signal: controller.signal,
      });

      const payload = (await res.json().catch(() => ({}))) as Partial<
        MealSuggestionsResponse & { error?: string }
      >;

      if (!res.ok || !Array.isArray(payload.suggestions)) {
        setError(
          payload.error ?? "Öğün önerisi oluşturulamadı. Lütfen tekrar deneyin."
        );
        return;
      }

      setProgress(100);
      setResult(payload as MealSuggestionsResponse);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setError("Öneri isteği iptal edildi.");
        return;
      }
      setError(
        "Öğün öneri servisine ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin."
      );
    } finally {
      abortRef.current = null;
      setLoading(false);
    }
  }

  async function handleAddSuggestionToDiary(
    suggestion: SafeMealSuggestion,
    idx: number
  ) {
    if (addingIdx !== null) return;
    const key = `${result?.meal_type ?? mealType}|${suggestion.dish_name}|${idx}`;
    if (addedKeys.has(key)) return;

    setAddingIdx(idx);
    setError(null);
    try {
      const res = await fetch("/api/client-portal/meals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clinicCode,
          clientId: client.id,
          dishName: suggestion.dish_name,
          portionLabel: suggestion.portion_label,
          mealType: result?.meal_type ?? mealType,
          mealContext: "Ev Yemeği",
          calories: suggestion.estimated_calories,
          protein: suggestion.protein,
          carbs: suggestion.carbs,
          fat: suggestion.fat,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        meal?: ClientPortalMeal;
        error?: string;
      };

      if (!res.ok || !payload.meal) {
        setError(
          payload.error ?? "Önerilen öğün günlüğe eklenemedi. Tekrar deneyin."
        );
        return;
      }

      setAddedKeys((prev) => new Set(prev).add(key));
      await onMealAdded(payload.meal);
    } catch {
      setError("Öğün günlüğe eklenirken bağlantı hatası oluştu.");
    } finally {
      setAddingIdx(null);
    }
  }

  const stageIndex = progress >= 72 ? 2 : progress >= 36 ? 1 : 0;

  return (
    <section
      aria-label="Kalan Hedefe Göre Ne Yesem?"
      className="rounded-3xl border border-[#E5E1D8] bg-white p-5 shadow-2xs sm:p-6"
    >
      {/* Üst Başlık & Alerji Kalkanı Rozeti */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#0F5132]">
            <ChefHat size={14} style={{ color: accent }} />
            Alerji-Güvenli Akıllı Öneri
          </span>
          <h2 className="font-display mt-1 text-xl font-semibold tracking-tight text-[#18221D]">
            Kalan Hedefe Göre Ne Yesem?
          </h2>
        </div>

        {activeShieldItems.length > 0 ? (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-[11px] font-semibold text-rose-800">
            <ShieldCheck size={13} className="text-rose-600" />
            Alerji Kalkanı Aktif: {activeShieldItems.join(", ")}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E1D8] bg-[#FAFAF8] px-3 py-1 text-[11px] font-medium text-[#5B6861]">
            <ShieldCheck size={13} className="text-[#0F5132]" />
            Kayıtlı alerji yok — profilde güncellenebilir
          </span>
        )}
      </div>

      {/* Kalan Hedef & En Düşük 3 Mikro Besin Özeti */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] px-4 py-3 text-xs">
        <div className="flex flex-wrap items-center gap-3 font-mono">
          <span className="text-[#5B6861]">
            Kalan:{" "}
            <strong className="font-semibold text-[#18221D]">
              {liveSnapshot.remainingCal} kcal
            </strong>
          </span>
          <span className="text-[#D5D0C5]">·</span>
          <span className="text-[#5B6861]">
            Protein{" "}
            <strong className="font-semibold text-[#18221D]">
              {liveSnapshot.remainingProt}g
            </strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-medium text-[#6B7871]">
            Desteklenecek mikro besinler:
          </span>
          {liveSnapshot.lowest3.map((item) => (
            <span
              key={item.key}
              className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-900"
            >
              {item.label} %{item.percent}
            </span>
          ))}
        </div>
      </div>

      {/* Öğün Zamanı Seçici + Öner Butonu */}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="grid flex-1 grid-cols-4 gap-1.5">
          {MEAL_TYPE_OPTIONS.map((opt) => {
            const selected = mealType === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={loading}
                onClick={() => setMealType(opt.value)}
                style={
                  selected
                    ? { backgroundColor: accent, borderColor: accent }
                    : undefined
                }
                className={`rounded-xl border py-2.5 text-xs font-semibold transition disabled:opacity-60 ${
                  selected
                    ? "text-white shadow-2xs"
                    : "border-[#E5E1D8] bg-white text-[#2F3B34] hover:border-[#CBC5B8] hover:bg-[#F7F5F0]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => void handleGenerateSuggestions()}
          disabled={loading}
          style={{ backgroundColor: accent }}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl px-5 py-3 text-xs font-semibold text-white shadow-xs transition hover:opacity-95 disabled:opacity-65"
        >
          {loading ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <Sparkles size={15} />
          )}
          Bana Özel Öğün Öner
        </button>
      </div>

      {/* Sakin Aşamalı Yükleme Paneli (Otomatik Kesilmez + İptal Butonu) */}
      {loading && (
        <div className="mt-4 rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-4">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#18221D]">
              Size özel güvenli öğün önerileri hazırlanıyor...
            </span>
            <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#5B6861]">
              <Clock size={11} />
              {formatElapsed(elapsedMs)} · %{Math.round(progress)}
            </span>
          </div>

          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-[#EAE6DC]">
            <div
              className="h-full rounded-full transition-[width] duration-300 ease-out"
              style={{
                width: `${Math.min(100, progress)}%`,
                backgroundColor: accent,
              }}
            />
          </div>

          <ol className="mt-3 space-y-1.5">
            {SUGGESTION_STAGES.map((label, idx) => {
              const done = idx < stageIndex;
              const active = idx === stageIndex;
              return (
                <li
                  key={label}
                  className={`flex items-center gap-2 text-[11px] ${
                    active
                      ? "font-semibold text-[#18221D]"
                      : done
                        ? "text-[#0F5132]"
                        : "text-[#7D8882]"
                  }`}
                >
                  {done ? (
                    <Check size={12} className="shrink-0 text-[#0F5132]" />
                  ) : active ? (
                    <Loader2
                      size={12}
                      className="shrink-0 animate-spin text-[#0F5132]"
                    />
                  ) : (
                    <span className="h-2 w-2 rounded-full bg-[#D5D0C5]" />
                  )}
                  <span>{label}</span>
                </li>
              );
            })}
          </ol>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E1D8] pt-2.5 text-[11px] text-[#5B6861]">
            <span>
              {elapsedMs >= 15_000
                ? "Alerji kalkanı ve mikro besin eşleştirmesi sürüyor, tamamlandığında otomatik açılacak..."
                : "Öneriler iki aşamalı güvenlik filtresinden geçirilir."}
            </span>
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="rounded-lg border border-[#E5E1D8] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#4D5A53] transition hover:bg-[#F7F5F0]"
            >
              İptal Et
            </button>
          </div>
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
        >
          {error}
        </p>
      )}

      {/* Güvenli Boş Durum (Tüm adaylar alerjen filtresine takıldıysa) */}
      {!loading && result && result.empty_safe_message && (
        <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-950">
          <AlertTriangle
            size={16}
            className="mt-0.5 shrink-0 text-amber-600"
          />
          <div>
            <p className="font-semibold text-amber-950">
              Güvenli Otomatik Öneri Bulunamadı
            </p>
            <p className="mt-1 leading-relaxed">{result.empty_safe_message}</p>
          </div>
        </div>
      )}

      {/* Güvenli Öneri Kartları */}
      {!loading && result && result.suggestions.length > 0 && (
        <div className="mt-5 space-y-3.5">
          {result.blocked_count > 0 && (
            <p className="text-[11px] font-medium text-[#0F5132]">
              Güvenlik filtresi: {result.blocked_count} riskli aday otomatik
              olarak elendi; aşağıda yalnızca doğrulanmış güvenli seçenekler
              listeleniyor.
            </p>
          )}

          {result.suggestions.map((item, idx) => {
            const addedKey = `${result.meal_type}|${item.dish_name}|${idx}`;
            const isAdded = addedKeys.has(addedKey);
            const isAdding = addingIdx === idx;

            return (
              <article
                key={addedKey}
                className="rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-4 transition hover:border-[#CBC5B8]"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-semibold text-[#18221D]">
                      {item.dish_name}
                    </h3>
                    <p className="text-xs text-[#5B6861]">
                      {item.portion_label}
                    </p>
                  </div>

                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-800">
                    <ShieldCheck size={12} className="text-emerald-600" />
                    Deterministik alerjen taramasından geçti
                  </span>
                </div>

                {/* Malzemeler */}
                {item.ingredients.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {item.ingredients.map((ing) => (
                      <span
                        key={ing}
                        className="rounded-lg border border-[#E5E1D8] bg-white px-2 py-0.5 text-[11px] text-[#3E4C45]"
                      >
                        {ing}
                      </span>
                    ))}
                  </div>
                )}

                {/* Tahmini Makro & Kalori */}
                <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                  <div className="rounded-xl border border-[#E5E1D8] bg-white py-2">
                    <div className="font-mono text-xs font-semibold text-[#18221D]">
                      {item.estimated_calories} kcal
                    </div>
                    <div className="text-[10px] text-[#6B7871]">Kalori</div>
                  </div>
                  <div className="rounded-xl border border-[#E5E1D8] bg-white py-2">
                    <div className="font-mono text-xs font-semibold text-[#18221D]">
                      {item.protein}g
                    </div>
                    <div className="text-[10px] text-[#6B7871]">Protein</div>
                  </div>
                  <div className="rounded-xl border border-[#E5E1D8] bg-white py-2">
                    <div className="font-mono text-xs font-semibold text-[#18221D]">
                      {item.carbs}g
                    </div>
                    <div className="text-[10px] text-[#6B7871]">Karb.</div>
                  </div>
                  <div className="rounded-xl border border-[#E5E1D8] bg-white py-2">
                    <div className="font-mono text-xs font-semibold text-[#18221D]">
                      {item.fat}g
                    </div>
                    <div className="text-[10px] text-[#6B7871]">Yağ</div>
                  </div>
                </div>

                {/* Neden Sana Özel? (Sayısal Klinik Gerekçe) */}
                {item.why_it_fits && (
                  <div className="mt-3 rounded-xl border border-[#0F5132]/20 bg-[#0F5132]/[0.05] px-3 py-2.5 text-xs text-[#18221D]">
                    <span className="font-semibold text-[#0F5132]">
                      Neden Sana Özel?{" "}
                    </span>
                    <span className="leading-relaxed text-[#2F3B34]">
                      {item.why_it_fits}
                    </span>
                  </div>
                )}

                {/* Desteklediği Mikro Besinler + Hazırlanış İpucu */}
                <div className="mt-3 space-y-1.5 text-xs text-[#4D5A53]">
                  {item.target_micronutrients.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-[#0F5132]">
                        Desteklediği mikro besinler:
                      </span>
                      {item.target_micronutrients.map((micro) => (
                        <span
                          key={micro}
                          className="rounded-full border border-[#0F5132]/20 bg-[#0F5132]/8 px-2 py-0.5 text-[10px] font-semibold text-[#0F5132]"
                        >
                          {micro}
                        </span>
                      ))}
                    </div>
                  )}
                  <p className="text-[11px] leading-relaxed text-[#5B6861]">
                    <strong className="font-semibold text-[#3E4C45]">
                      Hazırlanış:{" "}
                    </strong>
                    {item.preparation_note}
                  </p>
                </div>

                {/* Tek Tık Günlüğe Ekle Butonu */}
                <div className="mt-3 flex justify-end">
                  <button
                    type="button"
                    disabled={isAdded || addingIdx !== null}
                    onClick={() => void handleAddSuggestionToDiary(item, idx)}
                    style={
                      !isAdded ? { backgroundColor: accent } : undefined
                    }
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                      isAdded
                        ? "border border-emerald-200 bg-emerald-50 text-emerald-800"
                        : "text-white shadow-2xs hover:opacity-92 disabled:opacity-60"
                    }`}
                  >
                    {isAdding ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : isAdded ? (
                      <CheckCircle2 size={13} />
                    ) : (
                      <Plus size={13} />
                    )}
                    {isAdded
                      ? "Günlüğünüze Eklendi (Onay Bekliyor)"
                      : "Bu Öğünü Günlüğüme Ekle"}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Sabit CDSS Alerji & Çapraz Bulaşma Güvenlik Notu */}
      <p
        role="note"
        className="mt-4 flex items-start gap-2 rounded-2xl border border-[#E5E1D8] bg-[#F7F5F0] px-3.5 py-2.5 text-[11px] leading-relaxed text-[#5B6861]"
      >
        <ShieldAlert size={14} className="mt-0.5 shrink-0 text-[#7D8882]" />
        <span>
          Yapay zeka destekli beslenme önerisidir; ciddi alerji/anafilaksi riski
          ve çapraz bulaşma için paket etiketlerini kontrol edin ve
          diyetisyeninize danışın.
        </span>
      </p>
    </section>
  );
}

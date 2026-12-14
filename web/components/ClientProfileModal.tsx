"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Droplets,
  HeartPulse,
  Loader2,
  Plus,
  Sparkles,
  Target,
  UserPen,
  UserPlus,
  X,
} from "lucide-react";
import {
  ALLERGY_PRESETS,
  DEFAULT_DAILY_WATER_GOAL_ML,
  DIETARY_TAG_PRESETS,
  normalizeStringArray,
  PRIMARY_GOAL_OPTIONS,
} from "@/lib/personalization";
import { supabase } from "@/lib/supabase";
import type { ActivityLevel, BiologicalSex, Client } from "@/lib/types";

type Props = {
  mode: "create" | "edit";
  clinicId: string;
  client?: Client | null;
  accent: string;
  onClose: () => void;
  onSaved: (saved: Client, mode: "create" | "edit") => void;
};

const SEX_OPTIONS: ReadonlyArray<{ value: BiologicalSex; label: string }> = [
  { value: "female", label: "Kadın" },
  { value: "male", label: "Erkek" },
  { value: "other", label: "Belirtilmemiş" },
];

const ACTIVITY_OPTIONS: ReadonlyArray<{
  value: ActivityLevel;
  label: string;
  multiplier: number;
  hint: string;
}> = [
  {
    value: "sedentary",
    label: "Sedanter",
    multiplier: 1.2,
    hint: "Masa başı, düşük hareket",
  },
  {
    value: "light",
    label: "Hafif Aktif",
    multiplier: 1.375,
    hint: "Haftada 1–3 hafif egzersiz",
  },
  {
    value: "moderate",
    label: "Orta Aktif",
    multiplier: 1.55,
    hint: "Haftada 3–5 orta egzersiz",
  },
  {
    value: "active",
    label: "Aktif",
    multiplier: 1.725,
    hint: "Haftada 6–7 yoğun egzersiz",
  },
  {
    value: "very_active",
    label: "Çok Aktif / Sporcu",
    multiplier: 1.9,
    hint: "Günde çift antrenman / fiziksel iş",
  },
];

function normalizeSexOption(raw?: string | null): BiologicalSex {
  const val = (raw ?? "").trim().toLowerCase();
  if (val === "female" || val === "kadın" || val === "kadin" || val === "f") {
    return "female";
  }
  if (val === "male" || val === "erkek" || val === "m") {
    return "male";
  }
  return "other";
}

function normalizeActivityOption(raw?: string | null): ActivityLevel {
  const val = (raw ?? "").trim().toLowerCase();
  if (
    val === "sedentary" ||
    val === "light" ||
    val === "moderate" ||
    val === "active" ||
    val === "very_active"
  ) {
    return val;
  }
  if (val === "sedanter" || val === "dusuk") return "sedentary";
  if (val === "hafif") return "light";
  if (val === "aktif" || val === "yuksek") return "active";
  if (val === "cok_aktif" || val === "sporcu") return "very_active";
  return "moderate";
}

function parseOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed.replace(",", "."));
  return Number.isFinite(parsed) ? parsed : NaN;
}

export default function ClientProfileModal({
  mode,
  clinicId,
  client,
  accent,
  onClose,
  onSaved,
}: Props) {
  const isEdit = mode === "edit" && Boolean(client);
  const [activeTab, setActiveTab] = useState<"profile" | "personalization">(
    "profile"
  );

  // Bölüm 1: Kimlik & Antropometri + Makro Hedefleri
  const [fullName, setFullName] = useState(
    isEdit ? client?.full_name ?? "" : ""
  );
  const [age, setAge] = useState(
    isEdit && client?.age != null ? String(client.age) : ""
  );
  const [biologicalSex, setBiologicalSex] = useState<BiologicalSex>(
    isEdit ? normalizeSexOption(client?.biological_sex) : "female"
  );
  const [heightCm, setHeightCm] = useState(
    isEdit && client?.height_cm != null ? String(client.height_cm) : ""
  );
  const [weightKg, setWeightKg] = useState(
    isEdit && client?.weight_kg != null ? String(client.weight_kg) : ""
  );
  const [activityLevel, setActivityLevel] = useState<ActivityLevel>(
    isEdit ? normalizeActivityOption(client?.activity_level) : "moderate"
  );

  const [targetCalories, setTargetCalories] = useState(
    isEdit && client?.target_calories != null
      ? String(client.target_calories)
      : "2000"
  );
  const [targetProtein, setTargetProtein] = useState(
    isEdit && client?.target_protein != null
      ? String(client.target_protein)
      : "125"
  );
  const [targetCarbs, setTargetCarbs] = useState(
    isEdit && client?.target_carbs != null ? String(client.target_carbs) : "225"
  );
  const [targetFat, setTargetFat] = useState(
    isEdit && client?.target_fat != null ? String(client.target_fat) : "62"
  );

  // Bölüm 2: Kişiselleştirme (Hedef, Alerjiler, Beslenme Tercihleri, Hedef Kilo, Su, Haftalık Odak)
  const [primaryGoal, setPrimaryGoal] = useState<string>(
    isEdit && client?.primary_goal ? client.primary_goal : "Sağlıklı Beslenme"
  );
  const [allergies, setAllergies] = useState<string[]>(
    isEdit ? normalizeStringArray(client?.allergies) : []
  );
  const [customAllergyDraft, setCustomAllergyDraft] = useState("");
  const [dietaryTags, setDietaryTags] = useState<string[]>(
    isEdit ? normalizeStringArray(client?.dietary_tags) : []
  );
  const [targetWeightKg, setTargetWeightKg] = useState(
    isEdit && client?.target_weight_kg != null
      ? String(client.target_weight_kg)
      : ""
  );
  const [dailyWaterGoalMl, setDailyWaterGoalMl] = useState(
    isEdit && client?.daily_water_goal_ml != null
      ? String(client.daily_water_goal_ml)
      : String(DEFAULT_DAILY_WATER_GOAL_ML)
  );
  const [weeklyFocusNote, setWeeklyFocusNote] = useState(
    isEdit ? client?.weekly_focus_note ?? "" : ""
  );

  const [calcHint, setCalcHint] = useState<string | null>(null);
  const [invalidFields, setInvalidFields] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function clearFieldError(field: string) {
    if (!invalidFields.has(field)) return;
    setInvalidFields((prev) => {
      const next = new Set(prev);
      next.delete(field);
      return next;
    });
  }

  function inputStyle(field: string, baseClass: string): string {
    if (invalidFields.has(field)) {
      return `${baseClass} border-rose-400 bg-rose-50/45 ring-2 ring-rose-200 focus:border-rose-500`;
    }
    return `${baseClass} border-[#E5E1D8] bg-white focus:border-[#0F5132]`;
  }

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [saving, onClose]);

  function toggleListItem(
    list: string[],
    setter: (next: string[]) => void,
    item: string
  ) {
    const key = item.toLocaleLowerCase("tr-TR");
    const exists = list.some((x) => x.toLocaleLowerCase("tr-TR") === key);
    if (exists) {
      setter(list.filter((x) => x.toLocaleLowerCase("tr-TR") !== key));
    } else {
      setter([...list, item]);
    }
  }

  function handleAddCustomAllergy() {
    const cleaned = customAllergyDraft.trim();
    if (!cleaned) return;
    const key = cleaned.toLocaleLowerCase("tr-TR");
    if (!allergies.some((x) => x.toLocaleLowerCase("tr-TR") === key)) {
      setAllergies([...allergies, cleaned.slice(0, 60)]);
    }
    setCustomAllergyDraft("");
  }

  function handleCalculateTargets() {
    const parsedAge = parseOptionalNumber(age);
    const parsedHeight = parseOptionalNumber(heightCm);
    const parsedWeight = parseOptionalNumber(weightKg);

    const missing = new Set<string>();
    if (
      parsedAge === null ||
      Number.isNaN(parsedAge) ||
      parsedAge < 10 ||
      parsedAge > 120
    ) {
      missing.add("age");
    }
    if (
      parsedHeight === null ||
      Number.isNaN(parsedHeight) ||
      parsedHeight < 100 ||
      parsedHeight > 250
    ) {
      missing.add("height_cm");
    }
    if (
      parsedWeight === null ||
      Number.isNaN(parsedWeight) ||
      parsedWeight < 25 ||
      parsedWeight > 300
    ) {
      missing.add("weight_kg");
    }

    if (missing.size > 0) {
      setInvalidFields(missing);
      setError(
        "Mifflin-St Jeor hedef hesabı için işaretli Yaş (10–120), Boy (100–250 cm) ve Kilo (25–300 kg) alanlarını doldurun."
      );
      setCalcHint(null);
      return;
    }

    setInvalidFields(new Set());
    setError(null);
    const activityOption =
      ACTIVITY_OPTIONS.find((opt) => opt.value === activityLevel) ??
      ACTIVITY_OPTIONS[2];

    const base = 10 * parsedWeight! + 6.25 * parsedHeight! - 5 * parsedAge!;
    const bmr =
      biologicalSex === "male"
        ? base + 5
        : biologicalSex === "female"
          ? base - 161
          : base - 78;

    const rawTdee = Math.max(1200, Math.round(bmr * activityOption.multiplier));
    const roundedKcal = Math.round(rawTdee / 10) * 10;

    const proteinGrams = Math.round((roundedKcal * 0.25) / 4);
    const fatGrams = Math.round((roundedKcal * 0.28) / 9);
    const carbsGrams = Math.max(
      0,
      Math.round((roundedKcal - proteinGrams * 4 - fatGrams * 9) / 4)
    );

    setTargetCalories(String(roundedKcal));
    setTargetProtein(String(proteinGrams));
    setTargetCarbs(String(carbsGrams));
    setTargetFat(String(fatGrams));
    setCalcHint(
      `Mifflin-St Jeor TDEE: ~${roundedKcal} kcal (BMR ${Math.round(bmr)} kcal · ${activityOption.label}). Değerleri dilediğiniz gibi düzenleyebilirsiniz.`
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanedName = fullName.trim();
    if (cleanedName.length < 2) {
      setActiveTab("profile");
      setInvalidFields(new Set(["full_name"]));
      setError("Lütfen en az 2 karakterlik danışan adı soyadı girin.");
      return;
    }

    const parsedAge = parseOptionalNumber(age);
    if (
      parsedAge !== null &&
      (Number.isNaN(parsedAge) ||
        !Number.isInteger(parsedAge) ||
        parsedAge < 5 ||
        parsedAge > 120)
    ) {
      setActiveTab("profile");
      setInvalidFields(new Set(["age"]));
      setError("Yaş alanı 5–120 arasında tam sayı olmalıdır.");
      return;
    }

    const parsedHeight = parseOptionalNumber(heightCm);
    if (
      parsedHeight !== null &&
      (Number.isNaN(parsedHeight) || parsedHeight < 80 || parsedHeight > 250)
    ) {
      setActiveTab("profile");
      setInvalidFields(new Set(["height_cm"]));
      setError("Boy alanı 80–250 cm arasında olmalıdır.");
      return;
    }

    const parsedWeight = parseOptionalNumber(weightKg);
    if (
      parsedWeight !== null &&
      (Number.isNaN(parsedWeight) || parsedWeight < 20 || parsedWeight > 350)
    ) {
      setActiveTab("profile");
      setInvalidFields(new Set(["weight_kg"]));
      setError("Kilo alanı 20–350 kg arasında olmalıdır.");
      return;
    }

    const parsedTargetWeight = parseOptionalNumber(targetWeightKg);
    if (
      parsedTargetWeight !== null &&
      (Number.isNaN(parsedTargetWeight) ||
        parsedTargetWeight < 25 ||
        parsedTargetWeight > 300)
    ) {
      setActiveTab("personalization");
      setInvalidFields(new Set(["target_weight_kg"]));
      setError("Hedef kilo 25–300 kg arasında olmalıdır.");
      return;
    }

    const parsedWaterGoal = parseOptionalNumber(dailyWaterGoalMl);
    if (
      parsedWaterGoal === null ||
      Number.isNaN(parsedWaterGoal) ||
      parsedWaterGoal < 500 ||
      parsedWaterGoal > 8000
    ) {
      setActiveTab("personalization");
      setInvalidFields(new Set(["daily_water_goal_ml"]));
      setError("Günlük su hedefi 500–8000 ml arasında olmalıdır.");
      return;
    }

    const kcal = Math.round(Number(targetCalories));
    const protein = Math.round(Number(targetProtein));
    const carbs = Math.round(Number(targetCarbs));
    const fat = Math.round(Number(targetFat));

    const badMacros = new Set<string>();
    if (!Number.isFinite(kcal) || kcal < 500 || kcal > 10000) {
      badMacros.add("target_calories");
    }
    if (!Number.isFinite(protein) || protein < 0 || protein > 1000) {
      badMacros.add("target_protein");
    }
    if (!Number.isFinite(carbs) || carbs < 0 || carbs > 1500) {
      badMacros.add("target_carbs");
    }
    if (!Number.isFinite(fat) || fat < 0 || fat > 500) {
      badMacros.add("target_fat");
    }

    if (badMacros.size > 0) {
      setActiveTab("profile");
      setInvalidFields(badMacros);
      setError(
        "Günlük kalori (500–10000 kcal) ve makro hedefleri için geçerli sayısal değerler girin."
      );
      return;
    }

    setInvalidFields(new Set());
    setSaving(true);
    setError(null);

    const normalizedWeight =
      parsedWeight !== null ? Math.round(parsedWeight * 10) / 10 : null;
    const normalizedTargetWeight =
      parsedTargetWeight !== null
        ? Math.round(parsedTargetWeight * 10) / 10
        : null;

    const commonPayload = {
      full_name: cleanedName,
      age: parsedAge,
      biological_sex: biologicalSex,
      height_cm:
        parsedHeight !== null ? Math.round(parsedHeight * 10) / 10 : null,
      weight_kg: normalizedWeight,
      activity_level: activityLevel,
      target_calories: kcal,
      target_protein: protein,
      target_carbs: carbs,
      target_fat: fat,
      primary_goal: primaryGoal.trim() || null,
      allergies: normalizeStringArray(allergies),
      dietary_tags: normalizeStringArray(dietaryTags),
      target_weight_kg: normalizedTargetWeight,
      daily_water_goal_ml: Math.round(parsedWaterGoal),
      weekly_focus_note: weeklyFocusNote.trim() || null,
    };

    try {
      if (isEdit && client) {
        const { data, error: updError } = await supabase
          .from("clients")
          .update(commonPayload)
          .eq("id", client.id)
          .eq("clinic_id", clinicId)
          .select("*")
          .single();

        if (updError || !data) {
          const codeTag = updError?.code ? ` [${updError.code}]` : "";
          setError(
            `Danışan profili güncellenemedi${codeTag}: ${updError?.message ?? "Yetkinizi kontrol edin."}`
          );
          return;
        }
        onSaved(data as Client, "edit");
      } else {
        const { data, error: insError } = await supabase
          .from("clients")
          .insert({
            clinic_id: clinicId,
            ...commonPayload,
          })
          .select("*")
          .single();

        if (insError || !data) {
          const codeTag = insError?.code ? ` [${insError.code}]` : "";
          setError(
            `Yeni danışan eklenemedi${codeTag}: ${insError?.message ?? "Klinik kotası veya yetkinizi kontrol edin."}`
          );
          return;
        }

        const createdClient = data as Client;

        // Yeni danışanda başlangıç kilosu girildiyse ilk tartımı otomatik kaydet
        if (normalizedWeight !== null) {
          await supabase.from("client_weight_logs").insert({
            clinic_id: clinicId,
            client_id: createdClient.id,
            weight_kg: normalizedWeight,
            note: "Başlangıç ölçümü",
          });
        }

        onSaved(createdClient, "create");
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="client-profile-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#18221D]/45 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl border border-[#E5E1D8] bg-white shadow-2xl sm:max-w-xl sm:rounded-3xl"
      >
        {/* Başlık */}
        <div className="sticky top-0 z-10 border-b border-[#E5E1D8] bg-white/95 px-6 py-4 backdrop-blur">
          <div className="flex items-start justify-between gap-3">
            <div>
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
                style={{ backgroundColor: accent }}
              >
                {isEdit ? <UserPen size={12} /> : <UserPlus size={12} />}
                {isEdit ? "Danışan Kişiselleştirme" : "Yeni Danışan Kaydı"}
              </span>
              <h2
                id="client-profile-modal-title"
                className="font-display mt-2 text-xl font-semibold tracking-tight text-[#18221D]"
              >
                {isEdit
                  ? "Danışanı Düzenle & Kişiselleştir"
                  : "Yeni Danışan Ekle"}
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              aria-label="Kapat"
              className="rounded-xl p-2 text-[#6B7871] transition hover:bg-[#F7F5F0] hover:text-[#18221D] disabled:opacity-50"
            >
              <X size={20} />
            </button>
          </div>

          {/* 2 Sekme */}
          <div
            role="tablist"
            aria-label="Danışan profili sekmeleri"
            className="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl border border-[#E5E1D8] bg-[#F7F5F0] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "profile"}
              onClick={() => setActiveTab("profile")}
              style={
                activeTab === "profile"
                  ? { backgroundColor: accent }
                  : undefined
              }
              className={`rounded-xl px-3 py-2 text-xs font-semibold transition ${
                activeTab === "profile"
                  ? "text-white shadow-2xs"
                  : "text-[#4D5A53] hover:text-[#18221D]"
              }`}
            >
              1. Antropometri &amp; Makrolar
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "personalization"}
              onClick={() => setActiveTab("personalization")}
              style={
                activeTab === "personalization"
                  ? { backgroundColor: accent }
                  : undefined
              }
              className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                activeTab === "personalization"
                  ? "text-white shadow-2xs"
                  : "text-[#4D5A53] hover:text-[#18221D]"
              }`}
            >
              <span>2. Hedef, Alerji &amp; Odak</span>
              {allergies.length > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] ${
                    activeTab === "personalization"
                      ? "bg-white/25 text-white"
                      : "bg-rose-100 text-rose-700"
                  }`}
                >
                  {allergies.length}
                </span>
              )}
            </button>
          </div>
        </div>

        <div className="space-y-5 px-6 py-5">
          {activeTab === "profile" ? (
            <>
              {/* Bölüm 1: Kimlik & Antropometri */}
              <section className="space-y-3.5 rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#4D5A53]">
                  Kimlik &amp; Antropometrik Profil
                </h3>

                <div>
                  <label
                    htmlFor="client-full-name"
                    className="mb-1.5 block text-xs font-semibold text-[#3E4C45]"
                  >
                    Ad Soyad *
                  </label>
                  <input
                    id="client-full-name"
                    type="text"
                    required
                    disabled={saving}
                    aria-invalid={invalidFields.has("full_name")}
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      clearFieldError("full_name");
                    }}
                    placeholder="Örn. Zeynep Kaya"
                    className={inputStyle(
                      "full_name",
                      "w-full rounded-xl border px-3.5 py-2.5 text-sm font-medium text-[#18221D] outline-none transition placeholder:font-normal placeholder:text-[#9AA59F]"
                    )}
                  />
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <label className="text-xs font-semibold text-[#3E4C45]">
                    Yaş
                    <input
                      type="number"
                      min={5}
                      max={120}
                      step={1}
                      disabled={saving}
                      aria-invalid={invalidFields.has("age")}
                      value={age}
                      onChange={(e) => {
                        setAge(e.target.value);
                        clearFieldError("age");
                      }}
                      placeholder="Örn. 28"
                      className={inputStyle(
                        "age",
                        "mt-1.5 w-full rounded-xl border px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:text-[#9AA59F]"
                      )}
                    />
                  </label>

                  <label className="text-xs font-semibold text-[#3E4C45]">
                    Boy (cm)
                    <input
                      type="number"
                      min={80}
                      max={250}
                      step={0.5}
                      disabled={saving}
                      aria-invalid={invalidFields.has("height_cm")}
                      value={heightCm}
                      onChange={(e) => {
                        setHeightCm(e.target.value);
                        clearFieldError("height_cm");
                      }}
                      placeholder="Örn. 178"
                      className={inputStyle(
                        "height_cm",
                        "mt-1.5 w-full rounded-xl border px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:text-[#9AA59F]"
                      )}
                    />
                  </label>

                  <label className="text-xs font-semibold text-[#3E4C45]">
                    Kilo (kg)
                    <input
                      type="number"
                      min={20}
                      max={350}
                      step={0.1}
                      disabled={saving}
                      aria-invalid={invalidFields.has("weight_kg")}
                      value={weightKg}
                      onChange={(e) => {
                        setWeightKg(e.target.value);
                        clearFieldError("weight_kg");
                      }}
                      placeholder="Örn. 76.5"
                      className={inputStyle(
                        "weight_kg",
                        "mt-1.5 w-full rounded-xl border px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:text-[#9AA59F]"
                      )}
                    />
                  </label>

                  <label className="text-xs font-semibold text-[#3E4C45]">
                    Cinsiyet
                    <select
                      disabled={saving}
                      value={biologicalSex}
                      onChange={(e) =>
                        setBiologicalSex(e.target.value as BiologicalSex)
                      }
                      className="mt-1.5 w-full rounded-xl border border-[#E5E1D8] bg-white px-2.5 py-2.5 text-sm font-medium text-[#18221D] outline-none transition focus:border-[#0F5132]"
                    >
                      {SEX_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                <div>
                  <label
                    htmlFor="client-activity-level"
                    className="mb-1.5 block text-xs font-semibold text-[#3E4C45]"
                  >
                    Aktivite Düzeyi
                  </label>
                  <select
                    id="client-activity-level"
                    disabled={saving}
                    value={activityLevel}
                    onChange={(e) =>
                      setActivityLevel(e.target.value as ActivityLevel)
                    }
                    className="w-full rounded-xl border border-[#E5E1D8] bg-white px-3.5 py-2.5 text-sm font-medium text-[#18221D] outline-none transition focus:border-[#0F5132]"
                  >
                    {ACTIVITY_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label} — {opt.hint}
                      </option>
                    ))}
                  </select>
                </div>
              </section>

              {/* Bölüm 2: Akıllı Hedef Hesaplayıcı + Günlük Makro Hedefleri */}
              <section className="space-y-3.5 rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[#4D5A53]">
                    Günlük Kalori &amp; Makro Hedefleri
                  </h3>
                  <button
                    type="button"
                    onClick={handleCalculateTargets}
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#0F5132]/30 bg-[#0F5132]/10 px-3 py-1.5 text-xs font-semibold text-[#0F5132] transition hover:bg-[#0F5132]/18 disabled:opacity-60"
                  >
                    <Calculator size={13} />
                    Profiline Göre Hedef Hesapla
                  </button>
                </div>

                {calcHint && (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/75 px-3 py-2 text-[11px] text-emerald-950">
                    <CheckCircle2
                      size={14}
                      className="mt-0.5 shrink-0 text-[#0F5132]"
                    />
                    <span>{calcHint}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <label className="text-xs font-semibold text-[#3E4C45]">
                    Kalori (kcal) *
                    <input
                      type="number"
                      min={500}
                      max={10000}
                      required
                      disabled={saving}
                      aria-invalid={invalidFields.has("target_calories")}
                      value={targetCalories}
                      onChange={(e) => {
                        setTargetCalories(e.target.value);
                        clearFieldError("target_calories");
                      }}
                      placeholder="Örn. 2000"
                      className={inputStyle(
                        "target_calories",
                        "mt-1.5 w-full rounded-xl border px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:text-[#9AA59F]"
                      )}
                    />
                  </label>

                  <label className="text-xs font-semibold text-[#3E4C45]">
                    Protein (g) *
                    <input
                      type="number"
                      min={0}
                      max={1000}
                      required
                      disabled={saving}
                      aria-invalid={invalidFields.has("target_protein")}
                      value={targetProtein}
                      onChange={(e) => {
                        setTargetProtein(e.target.value);
                        clearFieldError("target_protein");
                      }}
                      placeholder="Örn. 125"
                      className={inputStyle(
                        "target_protein",
                        "mt-1.5 w-full rounded-xl border px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:text-[#9AA59F]"
                      )}
                    />
                  </label>

                  <label className="text-xs font-semibold text-[#3E4C45]">
                    Karb. (g) *
                    <input
                      type="number"
                      min={0}
                      max={1500}
                      required
                      disabled={saving}
                      aria-invalid={invalidFields.has("target_carbs")}
                      value={targetCarbs}
                      onChange={(e) => {
                        setTargetCarbs(e.target.value);
                        clearFieldError("target_carbs");
                      }}
                      placeholder="Örn. 225"
                      className={inputStyle(
                        "target_carbs",
                        "mt-1.5 w-full rounded-xl border px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:text-[#9AA59F]"
                      )}
                    />
                  </label>

                  <label className="text-xs font-semibold text-[#3E4C45]">
                    Yağ (g) *
                    <input
                      type="number"
                      min={0}
                      max={500}
                      required
                      disabled={saving}
                      aria-invalid={invalidFields.has("target_fat")}
                      value={targetFat}
                      onChange={(e) => {
                        setTargetFat(e.target.value);
                        clearFieldError("target_fat");
                      }}
                      placeholder="Örn. 62"
                      className={inputStyle(
                        "target_fat",
                        "mt-1.5 w-full rounded-xl border px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:text-[#9AA59F]"
                      )}
                    />
                  </label>
                </div>

                <p className="flex items-center gap-1.5 text-[11px] text-[#5B6861]">
                  <Sparkles size={12} className="shrink-0 text-[#0F5132]" />
                  <span>
                    10 mikro besin RDA halkası bu antropometrik profille
                    otomatik yeniden hesaplanır.
                  </span>
                </p>
              </section>
            </>
          ) : (
            <>
              {/* Ana Hedef */}
              <section className="space-y-3 rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-4">
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#4D5A53]">
                  <Target size={13} style={{ color: accent }} />
                  Ana Klinik Hedef
                </h3>
                <div className="flex flex-wrap gap-2">
                  {PRIMARY_GOAL_OPTIONS.map((goal) => {
                    const selected = primaryGoal === goal;
                    return (
                      <button
                        key={goal}
                        type="button"
                        onClick={() => setPrimaryGoal(goal)}
                        style={
                          selected
                            ? { backgroundColor: accent, borderColor: accent }
                            : undefined
                        }
                        className={`rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                          selected
                            ? "text-white shadow-2xs"
                            : "border-[#E5E1D8] bg-white text-[#2F3B34] hover:border-[#CBC5B8] hover:bg-[#F7F5F0]"
                        }`}
                      >
                        {goal}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                  <label className="text-xs font-semibold text-[#3E4C45]">
                    Hedef Kilo (kg)
                    <input
                      type="number"
                      min={25}
                      max={300}
                      step={0.1}
                      disabled={saving}
                      aria-invalid={invalidFields.has("target_weight_kg")}
                      value={targetWeightKg}
                      onChange={(e) => {
                        setTargetWeightKg(e.target.value);
                        clearFieldError("target_weight_kg");
                      }}
                      placeholder="Örn. 72.0"
                      className={inputStyle(
                        "target_weight_kg",
                        "mt-1.5 w-full rounded-xl border px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:text-[#9AA59F]"
                      )}
                    />
                  </label>

                  <label className="text-xs font-semibold text-[#3E4C45]">
                    <span className="inline-flex items-center gap-1">
                      <Droplets size={12} className="text-sky-600" />
                      Günlük Su Hedefi (ml)
                    </span>
                    <input
                      type="number"
                      min={500}
                      max={8000}
                      step={50}
                      disabled={saving}
                      aria-invalid={invalidFields.has("daily_water_goal_ml")}
                      value={dailyWaterGoalMl}
                      onChange={(e) => {
                        setDailyWaterGoalMl(e.target.value);
                        clearFieldError("daily_water_goal_ml");
                      }}
                      placeholder="Örn. 2500"
                      className={inputStyle(
                        "daily_water_goal_ml",
                        "mt-1.5 w-full rounded-xl border px-3 py-2.5 font-mono text-sm font-semibold text-[#18221D] outline-none transition placeholder:font-sans placeholder:text-xs placeholder:font-normal placeholder:text-[#9AA59F]"
                      )}
                    />
                  </label>
                </div>
              </section>

              {/* Kesin Alerjiler */}
              <section className="space-y-3 rounded-2xl border border-rose-200/80 bg-rose-50/35 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-rose-900">
                    <AlertTriangle size={13} className="text-rose-600" />
                    Kesin Alerjiler
                  </h3>
                  <span className="text-[11px] font-medium text-rose-800/80">
                    AI öğün analizinde alerjen uyarısı tetikler
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {ALLERGY_PRESETS.map((item) => {
                    const active = allergies.some(
                      (a) =>
                        a.toLocaleLowerCase("tr-TR") ===
                        item.toLocaleLowerCase("tr-TR")
                    );
                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() =>
                          toggleListItem(allergies, setAllergies, item)
                        }
                        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? "border-rose-600 bg-rose-600 text-white shadow-2xs"
                            : "border-rose-200 bg-white text-rose-900 hover:bg-rose-50"
                        }`}
                      >
                        {item}
                      </button>
                    );
                  })}
                </div>

                {/* Özel Alerji Ekleme */}
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={customAllergyDraft}
                    onChange={(e) => setCustomAllergyDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddCustomAllergy();
                      }
                    }}
                    placeholder="Özel alerji ekle (ör. Kivi, Çilek)..."
                    className="min-w-0 flex-1 rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs text-[#18221D] outline-none transition focus:border-rose-500"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomAllergy}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-300 bg-white px-3 py-2 text-xs font-semibold text-rose-800 transition hover:bg-rose-100"
                  >
                    <Plus size={13} />
                    Ekle
                  </button>
                </div>

                {/* Özel eklenmiş alerjileri göster & çıkar */}
                {allergies.some(
                  (a) =>
                    !(ALLERGY_PRESETS as readonly string[]).some(
                      (p) =>
                        p.toLocaleLowerCase("tr-TR") ===
                        a.toLocaleLowerCase("tr-TR")
                    )
                ) && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {allergies
                      .filter(
                        (a) =>
                          !(ALLERGY_PRESETS as readonly string[]).some(
                            (p) =>
                              p.toLocaleLowerCase("tr-TR") ===
                              a.toLocaleLowerCase("tr-TR")
                          )
                      )
                      .map((custom) => (
                        <span
                          key={custom}
                          className="inline-flex items-center gap-1 rounded-full border border-rose-300 bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-900"
                        >
                          {custom}
                          <button
                            type="button"
                            aria-label={`${custom} alerjisini kaldır`}
                            onClick={() =>
                              toggleListItem(allergies, setAllergies, custom)
                            }
                            className="rounded-full p-0.5 hover:bg-rose-200"
                          >
                            <X size={11} />
                          </button>
                        </span>
                      ))}
                  </div>
                )}
              </section>

              {/* Beslenme Tercihi & Klinik Hassasiyetler */}
              <section className="space-y-3 rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-4">
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#4D5A53]">
                  <HeartPulse size={13} style={{ color: accent }} />
                  Beslenme Tercihi / Klinik Hassasiyet
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {DIETARY_TAG_PRESETS.map((tag) => {
                    const active = dietaryTags.some(
                      (t) =>
                        t.toLocaleLowerCase("tr-TR") ===
                        tag.toLocaleLowerCase("tr-TR")
                    );
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() =>
                          toggleListItem(dietaryTags, setDietaryTags, tag)
                        }
                        style={
                          active
                            ? { backgroundColor: accent, borderColor: accent }
                            : undefined
                        }
                        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                          active
                            ? "text-white shadow-2xs"
                            : "border-[#E5E1D8] bg-white text-[#2F3B34] hover:border-[#CBC5B8] hover:bg-[#F7F5F0]"
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Diyetisyenin Haftalık Odak Notu */}
              <section className="space-y-2 rounded-2xl border border-[#0F5132]/20 bg-[#0F5132]/[0.04] p-4">
                <label
                  htmlFor="weekly-focus-note"
                  className="block text-xs font-bold uppercase tracking-wider text-[#0F5132]"
                >
                  Diyetisyenin Haftalık Odak Notu
                </label>
                <p className="text-[11px] text-[#4D5A53]">
                  Danışan portalının üst kısmında &quot;Sana Özel Haftalık
                  Odak&quot; kartında görünür.
                </p>
                <textarea
                  id="weekly-focus-note"
                  rows={3}
                  maxLength={320}
                  disabled={saving}
                  value={weeklyFocusNote}
                  onChange={(e) => setWeeklyFocusNote(e.target.value)}
                  placeholder="Örn. Bu hafta akşam öğünlerinde tabağın yarısını taze yeşilliklerle dolduralım ve gün içinde 2.5 L suya ulaşalım."
                  className="w-full resize-none rounded-xl border border-[#E5E1D8] bg-white px-3.5 py-2.5 text-sm text-[#18221D] outline-none transition focus:border-[#0F5132]"
                />
              </section>
            </>
          )}

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
            >
              {error}
            </p>
          )}

          {/* Alt Butonlar */}
          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="flex-1 rounded-xl border border-[#E5E1D8] bg-white py-2.5 text-sm font-semibold text-[#2F3B34] transition hover:bg-[#F7F5F0] disabled:opacity-60"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={saving}
              style={{ backgroundColor: accent }}
              className="flex flex-[1.5] items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold text-white shadow-xs transition hover:opacity-95 disabled:opacity-60"
            >
              {saving && <Loader2 className="animate-spin" size={16} />}
              {isEdit ? "Değişiklikleri Kaydet" : "Danışanı Oluştur"}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

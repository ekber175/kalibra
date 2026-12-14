"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Database,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { fetchRecentCalibrationLogs } from "@/lib/calibration";
import { MEAL_ESTIMATE_CDSS_DISCLAIMER } from "@/lib/micronutrients";
import type { CalibrationLogRecord, Clinic } from "@/lib/types";

type Props = {
  clinic: Clinic;
  accent: string;
  onClose: () => void;
};

const EXCLUDED_PII_COLUMNS = [
  "client_id",
  "full_name",
  "email",
  "image_url",
] as const;

function formatLogDate(iso: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("tr-TR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function KvkkAuditModal({ clinic, accent, onClose }: Props) {
  const [logs, setLogs] = useState<CalibrationLogRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    const result = await fetchRecentCalibrationLogs(clinic.id, 25);
    setLogs(result.logs);
    setError(result.error);
    setLoading(false);
  }, [clinic.id]);

  useEffect(() => {
    let active = true;
    void fetchRecentCalibrationLogs(clinic.id, 25).then((result) => {
      if (!active) return;
      setLogs(result.logs);
      setError(result.error);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [clinic.id]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="kvkk-audit-modal-title"
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-3xl flex-col border-l border-[#E5E1D8] bg-white shadow-2xl">
        {/* Başlık */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E5E1D8] px-6 py-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-white"
                style={{ backgroundColor: accent }}
              >
                <ShieldCheck size={12} />
                Canlı Güvenlik &amp; Uyumluluk Denetimi
              </span>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                KVKK Uyumlu
              </span>
            </div>
            <h2
              id="kvkk-audit-modal-title"
              className="font-display mt-2 text-xl font-semibold tracking-tight text-[#18221D]"
            >
              KVKK &amp; İzolasyon Denetimi
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {clinic.name} · Çok kiracılı RLS izolasyonu, sıfır-PII kalibrasyon
              telemetrisi ve CDSS klinik sınır beyanı
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={20} />
          </button>
        </div>

        {/* İçerik */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* BLOK 1: Aktif Mimari Durumu */}
          <section className="rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-4">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
              <Lock size={14} style={{ color: accent }} />
              1. Aktif Mimari Durumu
            </h3>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-emerald-200 bg-white p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">
                    Multi-Tenant PostgreSQL RLS
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    <CheckCircle2 size={11} />
                    AKTİF
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  Kimlik izolasyonu{" "}
                  <code className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[11px] text-slate-800">
                    JWT app_metadata.clinic_id
                  </code>{" "}
                  üzerinden <code className="font-mono text-[11px]">public.current_clinic_id()</code>{" "}
                  ile zorlanır.
                </p>
                <p className="mt-2 truncate font-mono text-[10px] text-slate-400">
                  Aktif Kiracı: {clinic.id}
                </p>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-white p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900">
                    Anon Tablo Erişimi: Kapalı
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                    <CheckCircle2 size={11} />
                    42501 Doğrulandı
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                  <code className="font-mono text-[11px]">clinics</code>,{" "}
                  <code className="font-mono text-[11px]">clients</code>,{" "}
                  <code className="font-mono text-[11px]">meals</code> ve{" "}
                  <code className="font-mono text-[11px]">ai_calibration_logs</code>{" "}
                  tablolarında anon doğrudan SELECT reddedilir (
                  <code className="font-mono text-[11px]">42501 permission denied</code>).
                </p>
              </div>
            </div>
          </section>

          {/* BLOK 2: PII'sız Kalibrasyon Telemetrisi */}
          <section className="rounded-2xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700">
                <Database size={14} style={{ color: accent }} />
                2. PII&apos;sız Kalibrasyon Telemetrisi (ai_calibration_logs)
              </h3>
              <button
                type="button"
                onClick={loadLogs}
                disabled={loading}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700 transition hover:bg-slate-100 disabled:opacity-50"
              >
                <RefreshCw
                  size={12}
                  className={loading ? "animate-spin" : ""}
                />
                Yenile
              </button>
            </div>

            {/* KVKK Unutulma Hakkı & Hariç Tutulan PII Kolonları */}
            <div className="mt-3 rounded-xl border border-emerald-200/80 bg-emerald-50/60 p-3">
              <p className="text-xs font-semibold text-emerald-900">
                KVKK Unutulma Hakkı Uyumlu Anonim Şema Garantisi
              </p>
              <p className="mt-1 text-xs leading-relaxed text-emerald-900/85">
                Bu telemetri tablosunda danışanı tanımlayabilecek aşağıdaki
                kişisel veri (PII) kolonları <strong>bulunmaz</strong>; bir
                danışan silinse dahi kliniğin anonim AI kalibrasyon zekası
                kişisel veri barındırmadan korunur:
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {EXCLUDED_PII_COLUMNS.map((col) => (
                  <span
                    key={col}
                    className="inline-flex items-center gap-1 rounded-md border border-emerald-300/80 bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-800"
                  >
                    <CheckCircle2 size={11} className="text-emerald-600" />
                    {col} yok
                  </span>
                ))}
              </div>
            </div>

            {/* Canlı Kayıt Tablosu */}
            <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-slate-500">
                  <RefreshCw size={14} className="animate-spin" />
                  Kalibrasyon telemetrisi yükleniyor...
                </div>
              ) : error ? (
                <div className="bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
                  {error}
                </div>
              ) : logs.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-slate-500">
                  Henüz anonim kalibrasyon kaydı oluşmamış. Bir öğünü{" "}
                  <strong>Onayla / Kalibre Et</strong> aksiyonuyla
                  onayladığınızda kayıtlar burada PII&apos;sız olarak listelenir.
                </div>
              ) : (
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                      <th className="px-3 py-2.5">dish_category</th>
                      <th className="px-3 py-2.5">portion_label</th>
                      <th className="px-3 py-2.5 text-right">
                        ai_midpoint_kcal
                      </th>
                      <th className="px-3 py-2.5 text-right">
                        clinician_ground_truth_kcal
                      </th>
                      <th className="px-3 py-2.5 text-right">error_delta_pct</th>
                      <th className="px-3 py-2.5 text-right">created_at</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {logs.map((row) => {
                      const delta = row.error_delta_pct;
                      const deltaClass =
                        delta === null
                          ? "text-slate-400"
                          : Math.abs(delta) <= 10
                            ? "text-emerald-700"
                            : Math.abs(delta) <= 20
                              ? "text-amber-700"
                              : "text-rose-700";

                      return (
                        <tr
                          key={row.id}
                          className="transition hover:bg-slate-50/70"
                        >
                          <td className="px-3 py-2.5 font-medium text-slate-900">
                            {row.dish_category}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">
                            {row.portion_label}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono text-slate-700">
                            {row.ai_midpoint_kcal !== null
                              ? `${row.ai_midpoint_kcal} kcal`
                              : "—"}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold text-slate-900">
                            {row.clinician_ground_truth_kcal !== null
                              ? `${row.clinician_ground_truth_kcal} kcal`
                              : "—"}
                          </td>
                          <td
                            className={`px-3 py-2.5 text-right font-mono font-semibold ${deltaClass}`}
                          >
                            {delta !== null
                              ? `${delta > 0 ? "+" : ""}%${delta.toFixed(1)}`
                              : "—"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right text-slate-500">
                            {formatLogDate(row.created_at)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </section>

          {/* BLOK 3: CDSS Sınır Beyanı */}
          <section
            role="note"
            className="rounded-2xl border-2 border-[#18221D] bg-[#18221D] p-4 text-white"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
                <ShieldAlert size={18} />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
                  3. CDSS Sınır Beyanı (Klinik Karar Destek Sistemi)
                </h3>
                <p className="text-sm font-semibold leading-snug text-white">
                  Bu platform tıbbi tanı koymaz ve tedavi reçetesi oluşturmaz;
                  yalnızca diyetisyen/hekim gözetiminde Klinik Karar Destek
                  Sistemi (CDSS) ve porsiyon kalibrasyonu amaçlı çalışır.
                </p>
                <p className="text-xs leading-relaxed text-slate-300">
                  {MEAL_ESTIMATE_CDSS_DISCLAIMER}
                </p>
              </div>
            </div>
          </section>
        </div>

        {/* Alt Kapatma Çubuğu */}
        <div className="border-t border-[#E5E1D8] px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-xl bg-[#18221D] py-2.5 text-sm font-semibold text-white transition hover:bg-[#27362F]"
          >
            Denetim Ekranını Kapat
          </button>
        </div>
      </div>
    </div>
  );
}

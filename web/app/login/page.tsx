"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  ChevronDown,
  KeyRound,
  Leaf,
  Loader2,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Stethoscope,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import BrandLogo from "@/components/BrandLogo";

type DemoLoginResponse = {
  access_token?: string;
  refresh_token?: string;
  demo_mode?: boolean;
  error?: string;
};

const DEFAULT_DEMO_CODE = "BIRICIK-VIP";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailFormOpen, setEmailFormOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [demoLoading, setDemoLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [inviteCode, setInviteCode] = useState(DEFAULT_DEMO_CODE);
  const [portalError, setPortalError] = useState<string | null>(null);

  const busy = loading || demoLoading;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    setLoading(false);
    if (signInError) {
      setError("E-posta veya şifre hatalı.");
      return;
    }
    router.replace("/");
  }

  async function onDemoLogin() {
    setDemoLoading(true);
    setError(null);

    try {
      const response = await fetch("/api/demo-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });

      const payload = (await response
        .json()
        .catch(() => ({}))) as DemoLoginResponse;

      if (
        !response.ok ||
        !payload.access_token ||
        !payload.refresh_token
      ) {
        setError(
          payload.error ??
            "Demo uzman oturumu başlatılamadı. Lütfen daha sonra tekrar deneyin."
        );
        return;
      }

      const { error: sessionError } = await supabase.auth.setSession({
        access_token: payload.access_token,
        refresh_token: payload.refresh_token,
      });

      if (sessionError) {
        setError(
          `Demo oturumu tarayıcıya uygulanamadı: ${sessionError.message}`
        );
        return;
      }

      router.push("/");
      router.refresh();
    } catch {
      setError(
        "Demo giriş servisine ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin."
      );
    } finally {
      setDemoLoading(false);
    }
  }

  function openClientPortal(codeOverride?: string) {
    const cleaned = (codeOverride ?? inviteCode).trim().toUpperCase();
    if (!cleaned) {
      setPortalError("Lütfen geçerli bir klinik davet kodu girin.");
      return;
    }
    setPortalError(null);
    router.push(`/danisan?code=${encodeURIComponent(cleaned)}`);
  }

  function onPortalSubmit(e: React.FormEvent) {
    e.preventDefault();
    openClientPortal();
  }

  const normalizedCode = inviteCode.trim().toUpperCase() || DEFAULT_DEMO_CODE;

  return (
    <main className="min-h-screen bg-[#F7F5F0] px-4 py-10 text-[#18221D] sm:py-14">
      <div className="mx-auto w-full max-w-xl">
        {/* Çatı Marka Satırı */}
        <div className="mb-6 flex justify-center">
          <div className="inline-flex items-center rounded-full border border-[#E5E1D8] bg-white/90 px-4 py-1.5 shadow-2xs">
            <BrandLogo subtitle="Klinik Altyapısı" size="sm" />
          </div>
        </div>

        {/* Üst Klinik Başlık & Rol Seçim Kapısı */}
        <header className="mb-8 flex flex-col items-center text-center">
          <div className="flex h-13 w-13 items-center justify-center rounded-2xl border border-[#0F5132]/20 bg-white text-[#0F5132] shadow-xs">
            <Leaf size={25} />
          </div>
          <span className="mt-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#0F5132]">
            Biricik Beslenme Kliniği
          </span>
          <h1 className="font-display mt-1.5 text-3xl font-semibold tracking-tight text-[#18221D] sm:text-[34px]">
            Klinik Beslenme &amp; HITL Kapısı
          </h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-[#5B6861]">
            Diyetisyen uzman paneli ile canlı danışan portalı arasında tek
            tıkla geçiş yapın.
          </p>
        </header>

        {/* Alt Alta 2 Eşit Özenli Canlı Geçiş Kartı */}
        <div className="space-y-5">
          {/* 1. KART — Klinik Uzmanı Paneli (Diyetisyen) */}
          <section
            aria-labelledby="clinician-door-title"
            className="overflow-hidden rounded-3xl border border-[#E5E1D8] bg-white p-6 shadow-md shadow-[#18221D]/[0.04] transition hover:border-[#D3CEC2] sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#0F5132] text-white shadow-2xs">
                  <Stethoscope size={20} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#0F5132]">
                      01 · Uzman Girişi
                    </span>
                    <span className="rounded-full border border-[#0F5132]/20 bg-[#0F5132]/8 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#0F5132]">
                      Multi-Tenant RLS
                    </span>
                  </div>
                  <h2
                    id="clinician-door-title"
                    className="font-display mt-1 text-xl font-semibold tracking-tight text-[#18221D]"
                  >
                    Klinik Uzmanı Paneli (Diyetisyen)
                  </h2>
                </div>
              </div>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-[#4D5A53]">
              Danışan öğünlerini incele, AI kalori aralıklarını kalibre et, 10
              mikro besini ve KVKK izolasyonunu yönet.
            </p>

            {/* Ana Aksiyon: Tek Tık Demo Uzman Girişi */}
            <div className="mt-5">
              <button
                type="button"
                onClick={onDemoLogin}
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#0F5132] px-5 py-3.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0B3F27] disabled:opacity-60"
              >
                {demoLoading ? (
                  <Loader2 className="animate-spin" size={18} />
                ) : (
                  <Sparkles size={16} />
                )}
                <span>Demo Uzman Olarak Gir (Tek Tık)</span>
                {!demoLoading && <ArrowRight size={16} />}
              </button>

              <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-[#5B6861]">
                <ShieldCheck
                  size={14}
                  className="shrink-0 text-[#0F5132]"
                />
                <span>
                  Şifre gerektirmez — Gerçek Supabase JWT + klinik RLS oturumu
                  açılır.
                </span>
              </p>
            </div>

            {error && !emailFormOpen && (
              <p
                role="alert"
                className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800"
              >
                {error}
              </p>
            )}

            {/* Açılır / Kapanır E-posta & Şifre ile Klinik Girişi */}
            <div className="mt-5 border-t border-[#EFECE4] pt-4">
              <button
                type="button"
                onClick={() => {
                  setEmailFormOpen((prev) => !prev);
                  setError(null);
                }}
                aria-expanded={emailFormOpen}
                className="flex w-full items-center justify-between rounded-xl px-2 py-1.5 text-xs font-semibold text-[#4D5A53] transition hover:bg-[#F7F5F0] hover:text-[#18221D]"
              >
                <span className="inline-flex items-center gap-2">
                  <KeyRound size={14} className="text-[#0F5132]" />
                  E-posta &amp; Şifre ile Klinik Girişi
                </span>
                <ChevronDown
                  size={15}
                  className={`text-[#7D8882] transition-transform duration-200 ${
                    emailFormOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {emailFormOpen && (
                <form
                  onSubmit={onSubmit}
                  className="mt-4 space-y-3.5 rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] p-4"
                >
                  <div>
                    <label
                      htmlFor="clinician-email"
                      className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-[#4D5A53]"
                    >
                      E-posta
                    </label>
                    <input
                      id="clinician-email"
                      type="email"
                      required
                      disabled={busy}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="uzman@biricikbeslenme.com"
                      className="w-full rounded-xl border border-[#E5E1D8] bg-white px-3.5 py-2.5 text-sm text-[#18221D] outline-none transition focus:border-[#0F5132] disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="clinician-password"
                      className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-[#4D5A53]"
                    >
                      Şifre
                    </label>
                    <input
                      id="clinician-password"
                      type="password"
                      required
                      disabled={busy}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full rounded-xl border border-[#E5E1D8] bg-white px-3.5 py-2.5 text-sm text-[#18221D] outline-none transition focus:border-[#0F5132] disabled:opacity-60"
                    />
                  </div>

                  {error && (
                    <p
                      role="alert"
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
                    >
                      {error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={busy}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#18221D] py-2.5 text-sm font-semibold text-white transition hover:bg-[#27362F] disabled:opacity-60"
                  >
                    {loading && <Loader2 className="animate-spin" size={16} />}
                    Uzman Hesabıyla Giriş Yap
                  </button>
                </form>
              )}
            </div>
          </section>

          {/* 2. KART — Danışan Portalı (BIRICIK-VIP) */}
          <section
            aria-labelledby="client-door-title"
            className="overflow-hidden rounded-3xl border border-[#E5E1D8] bg-white p-6 shadow-md shadow-[#18221D]/[0.04] transition hover:border-[#D3CEC2] sm:p-7"
          >
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-[#0F5132]/20 bg-[#0F5132]/10 text-[#0F5132]">
                  <Smartphone size={20} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#0F5132]">
                      02 · Danışan Deneyimi
                    </span>
                    <span className="rounded-full border border-[#E5E1D8] bg-[#F7F5F0] px-2.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-[#18221D]">
                      {DEFAULT_DEMO_CODE}
                    </span>
                  </div>
                  <h2
                    id="client-door-title"
                    className="font-display mt-1 text-xl font-semibold tracking-tight text-[#18221D]"
                  >
                    Danışan Portalı ({DEFAULT_DEMO_CODE})
                  </h2>
                </div>
              </div>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-[#4D5A53]">
              Klinik davetiyle giriş yap, tabak fotoğrafını AI ile analiz ettir,
              diyetisyeninin onay ve kalibrasyon notlarını anlık takip et.
            </p>

            <form onSubmit={onPortalSubmit} className="mt-5 space-y-3.5">
              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label
                    htmlFor="clinic-invite-code"
                    className="text-[11px] font-semibold uppercase tracking-wide text-[#4D5A53]"
                  >
                    Klinik Davet Kodu
                  </label>
                  {inviteCode.trim().toUpperCase() !== DEFAULT_DEMO_CODE && (
                    <button
                      type="button"
                      onClick={() => {
                        setInviteCode(DEFAULT_DEMO_CODE);
                        setPortalError(null);
                      }}
                      className="font-mono text-[11px] font-semibold text-[#0F5132] underline-offset-2 hover:underline"
                    >
                      {DEFAULT_DEMO_CODE} doldur
                    </button>
                  )}
                </div>
                <input
                  id="clinic-invite-code"
                  type="text"
                  value={inviteCode}
                  onChange={(e) => {
                    setInviteCode(e.target.value.toUpperCase());
                    if (portalError) setPortalError(null);
                  }}
                  placeholder={DEFAULT_DEMO_CODE}
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  className="w-full rounded-2xl border border-[#E5E1D8] bg-[#FAFAF8] px-4 py-3 font-mono text-sm font-semibold tracking-widest text-[#18221D] uppercase outline-none transition focus:border-[#0F5132] focus:bg-white"
                />
              </div>

              {portalError && (
                <p
                  role="alert"
                  className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
                >
                  {portalError}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#0F5132] bg-[#18221D] px-5 py-3.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#0F5132] disabled:opacity-60"
              >
                <span>
                  <span className="font-mono tracking-wide">
                    {normalizedCode}
                  </span>{" "}
                  ile Danışan Portalını Aç
                </span>
                <ArrowRight size={16} />
              </button>
            </form>
          </section>
        </div>

        <footer className="mt-7 text-center text-[11px] leading-relaxed text-[#6B7871]">
          Klinik Karar Destek Sistemi (CDSS) · Tıbbi tanı koymaz · Tüm kalibrasyon
          kayıtları KVKK uyumlu ve PII&apos;sızdır.
        </footer>
      </div>
    </main>
  );
}

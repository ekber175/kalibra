"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Loader2, Lock, ShieldCheck, Trash2, X } from "lucide-react";
import { isProtectedDemoClient } from "@/lib/personalization";
import { supabase } from "@/lib/supabase";
import type { Client } from "@/lib/types";

type Props = {
  client: Client;
  clinicId: string;
  onClose: () => void;
  onDeleted: (deletedClientId: string) => Promise<void> | void;
};

export default function DeleteClientModal({
  client,
  clinicId,
  onClose,
  onDeleted,
}: Props) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isProtected = isProtectedDemoClient(client.id);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !deleting) onClose();
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [deleting, onClose]);

  async function handleConfirmDelete() {
    if (deleting) return;
    if (isProtected) {
      setError(
        "Demo ana danışanı silinemez — yeni test danışanı ekleyip silebilirsiniz."
      );
      return;
    }
    setDeleting(true);
    setError(null);

    try {
      // Foreign key kısıtına takılmamak için önce danışanın bağlı kayıtlarını sil
      const { error: mealsErr } = await supabase
        .from("meals")
        .delete()
        .eq("client_id", client.id);

      if (mealsErr) {
        const codeTag = mealsErr.code ? ` [${mealsErr.code}]` : "";
        setError(
          `Danışanın öğün kayıtları silinemedi${codeTag}: ${mealsErr.message}`
        );
        return;
      }

      await Promise.all([
        supabase
          .from("client_weight_logs")
          .delete()
          .eq("client_id", client.id)
          .eq("clinic_id", clinicId),
        supabase
          .from("client_water_logs")
          .delete()
          .eq("client_id", client.id)
          .eq("clinic_id", clinicId),
      ]);

      const { error: clientErr } = await supabase
        .from("clients")
        .delete()
        .eq("id", client.id)
        .eq("clinic_id", clinicId);

      if (clientErr) {
        const codeTag = clientErr.code ? ` [${clientErr.code}]` : "";
        setError(`Danışan silinemedi${codeTag}: ${clientErr.message}`);
        return;
      }

      await onDeleted(client.id);
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-client-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#18221D]/50 p-4 backdrop-blur-[2px]"
      onClick={(e) => {
        if (e.target === e.currentTarget && !deleting) onClose();
      }}
    >
      <div className="w-full max-w-md rounded-3xl border border-[#E5E1D8] bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
              <AlertTriangle size={22} />
            </div>
            <div>
              <h2
                id="delete-client-title"
                className="font-display text-xl font-semibold text-[#18221D]"
              >
                Danışanı Sil
              </h2>
              <p className="text-xs font-medium text-[#5B6861]">
                {client.full_name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={deleting}
            aria-label="Kapat"
            className="rounded-xl p-1.5 text-[#6B7871] transition hover:bg-[#F7F5F0] hover:text-[#18221D] disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-[#3E4C45]">
          <strong className="font-semibold text-[#18221D]">
            {client.full_name}
          </strong>{" "}
          adlı danışanın kişisel profili ve öğün geçmişi kalıcı olarak
          silinecek; anonim AI kalibrasyon kayıtları KVKK uyumlu şekilde
          korunacaktır.
        </p>

        <div className="mt-4 flex items-start gap-2 rounded-2xl border border-emerald-200/80 bg-emerald-50/60 px-3.5 py-2.5 text-xs text-emerald-950">
          <ShieldCheck size={15} className="mt-0.5 shrink-0 text-[#0F5132]" />
          <span>
            KVKK Unutulma Hakkı: Silme işlemi yalnızca kendi kliniğinizin
            kapsamındaki kişisel kayıtları temizler; kliniğinizin anonim
            few-shot kalibrasyon hafızası bozulmaz.
          </span>
        </div>

        {isProtected && (
          <div
            role="status"
            className="mt-4 flex items-start gap-2 rounded-2xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-medium text-amber-950"
          >
            <Lock size={15} className="mt-0.5 shrink-0 text-amber-700" />
            <span>
              Demo ana danışanı silinemez — yeni test danışanı ekleyip
              silebilirsiniz.
            </span>
          </div>
        )}

        {error && (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800"
          >
            {error}
          </p>
        )}

        <div className="mt-6 flex gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={deleting}
            className="flex-1 rounded-xl border border-[#E5E1D8] bg-white py-2.5 text-sm font-semibold text-[#2F3B34] transition hover:bg-[#F7F5F0] disabled:opacity-60"
          >
            Vazgeç
          </button>
          <button
            type="button"
            onClick={() => void handleConfirmDelete()}
            disabled={deleting || isProtected}
            className="flex flex-[1.3] items-center justify-center gap-2 rounded-xl bg-rose-600 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {deleting ? (
              <Loader2 size={16} className="animate-spin" />
            ) : isProtected ? (
              <Lock size={15} />
            ) : (
              <Trash2 size={15} />
            )}
            {isProtected ? "Demo Kaydı Korumalı" : "Danışanı Sil"}
          </button>
        </div>
      </div>
    </div>
  );
}

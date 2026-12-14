import { Suspense } from "react";
import type { Metadata } from "next";
import { Loader2 } from "lucide-react";
import ClientPortalView from "@/components/client-portal/ClientPortalView";

export const metadata: Metadata = {
  title: "Danışan Portalı · Biricik Beslenme Kliniği",
  description:
    "Klinik davetiyle tabak fotoğrafı AI analizi, 10 mikro besin özeti ve diyetisyen HITL onay takibi.",
};

function PortalLoadingFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F7F5F0]">
      <Loader2 className="animate-spin text-[#0F5132]" size={26} />
    </div>
  );
}

export default function ClientPortalPage() {
  return (
    <Suspense fallback={<PortalLoadingFallback />}>
      <ClientPortalView />
    </Suspense>
  );
}

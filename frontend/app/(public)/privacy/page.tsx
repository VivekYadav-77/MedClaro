import type { Metadata } from "next";
import { TrustCenter } from "@/components/trust-center";

export const metadata: Metadata = {
  title: "Privacy & Your Data | MedClaro",
  description:
    "How MedClaro protects owner-scoped health records, consent, AI processing, family sharing permissions, emergency QR cards, and account deletion."
};

export default function PrivacyPage() {
  return <TrustCenter activeTab="privacy" />;
}

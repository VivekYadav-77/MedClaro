import type { Metadata } from "next";
import { TrustCenter } from "@/components/trust-center";

export const metadata: Metadata = {
  title: "Medical Disclaimer & Safety | MedClaro",
  description:
    "How MedClaro keeps health explanations safe, educational, and transparent — plus privacy controls and when to seek emergency care."
};

export default function MedicalDisclaimerPage() {
  return <TrustCenter activeTab="disclaimer" />;
}

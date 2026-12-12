import { CoreExperience } from "@/components/marketing/core-experience";
import { FinalCta } from "@/components/marketing/final-cta";
import { Hero } from "@/components/marketing/hero";
import { HowItWorks } from "@/components/marketing/how-it-works";
import { SafetyTrust } from "@/components/marketing/safety-trust";

export default function LandingPage() {
  return (
    <>
      <Hero />
      <HowItWorks />
      <CoreExperience />
      <SafetyTrust />
      <FinalCta />
    </>
  );
}

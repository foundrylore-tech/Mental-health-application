import type { Metadata } from "next";
import { AuthPlaceholder } from "@/components/marketing/auth-placeholder";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

export default function SignInPage() {
  return <AuthPlaceholder mode="sign-in" />;
}

import { AuthForm } from "@/components/marketing/auth-form";
export const metadata = { title: "Sign in", robots: { index: false } };
export default function Page(){return <div className="px-4 py-12 sm:py-20"><AuthForm mode="sign-in"/></div>}

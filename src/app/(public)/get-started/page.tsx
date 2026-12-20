import { AuthForm } from "@/components/marketing/auth-form";
export const metadata = { title: "Get started", robots: { index: false } };
export default function Page(){return <div className="px-4 py-12 sm:py-20"><div className="mx-auto mb-6 max-w-md rounded-card bg-primary-soft p-4 text-sm">Calma is for adults aged 18 and older. Our legal and community documents are drafts pending professional review.</div><AuthForm mode="get-started"/></div>}

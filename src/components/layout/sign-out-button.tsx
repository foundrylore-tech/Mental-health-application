"use client";
import { useRouter } from "next/navigation";
export function SignOutButton(){const router=useRouter();return <button onClick={async()=>{await fetch("/api/auth/sign-out",{method:"POST"});router.push("/sign-in");}} className="min-h-10 rounded-control px-3 text-sm text-ink-muted hover:bg-sunken">Sign out</button>}

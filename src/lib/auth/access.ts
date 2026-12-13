import { redirect } from "next/navigation";
import { createSupabaseServerClient, hasSupabaseConfig } from "@/lib/supabase/server";

export type CurrentUserAccess = {
  id: string;
  userId: string;
  role: "member" | "moderator" | "admin";
  accountStatus: "active" | "suspended";
};

export type CurrentUserProfile = {
  id: string;
  userId: string;
  handle: string;
  normalizedHandle: string;
  onboardingCompleted: boolean;
};

export async function getCurrentUser() {
  if (!hasSupabaseConfig()) return null;
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) return null;
    return { supabase, user: data.user };
  } catch {
    return null;
  }
}

export async function requireUser() {
  const current = await getCurrentUser();
  if (!current) redirect("/sign-in");

  const { supabase, user } = current;
  if (!user.email_confirmed_at) redirect("/verify-email");

  let { data: accessRow } = await supabase
    .from("user_access")
    .select("id, user_id, role, account_status")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!accessRow) {
    const { data: createdAccess } = await supabase
      .from("user_access")
      .upsert(
        { user_id: user.id, role: "member", account_status: "active" },
        { onConflict: "user_id", ignoreDuplicates: true },
      )
      .select("id, user_id, role, account_status")
      .maybeSingle();
    accessRow = createdAccess;
  }

  if (!accessRow || accessRow.account_status !== "active") {
    redirect("/sign-in?error=unavailable");
  }

  const { data: profileRow } = await supabase
    .from("profiles")
    .select("id, user_id, handle, normalized_handle, onboarding_completed")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!profileRow?.onboarding_completed) {
    redirect("/onboarding");
  }

  const access: CurrentUserAccess = {
    id: accessRow.id,
    userId: accessRow.user_id,
    role: accessRow.role as CurrentUserAccess["role"],
    accountStatus: accessRow.account_status as CurrentUserAccess["accountStatus"],
  };

  const profile: CurrentUserProfile = {
    id: profileRow.id,
    userId: profileRow.user_id,
    handle: profileRow.handle,
    normalizedHandle: profileRow.normalized_handle,
    onboardingCompleted: profileRow.onboarding_completed,
  };

  return { user, access, profile, supabase };
}

export async function requireRole(roles: Array<"member" | "moderator" | "admin">) {
  const current = await requireUser();
  if (!roles.includes(current.access.role)) {
    throw new Error("Forbidden");
  }
  return current;
}

export async function requireActiveAccount() {
  return requireUser();
}

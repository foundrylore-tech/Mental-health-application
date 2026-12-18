export type ConfirmedSignOutResult =
  | { ok: true }
  | { ok: false; error: string };

export const SIGN_OUT_UNCONFIRMED_MESSAGE = "Unable to confirm sign out. Please try again.";

export async function executeConfirmedSignOut(deps: {
  fetchImpl?: typeof fetch;
  clearPrivateState: () => void;
  replaceLocation: (url: string) => void;
}): Promise<ConfirmedSignOutResult> {
  try {
    const fetchFn = deps.fetchImpl ?? fetch;
    const response = await fetchFn("/api/auth/sign-out", { method: "POST" });
    const data = (await response.json().catch(() => null)) as { ok?: boolean } | null;
    if (!response.ok || data?.ok !== true) {
      return { ok: false, error: SIGN_OUT_UNCONFIRMED_MESSAGE };
    }
    deps.clearPrivateState();
    deps.replaceLocation("/sign-in");
    return { ok: true };
  } catch {
    return { ok: false, error: SIGN_OUT_UNCONFIRMED_MESSAGE };
  }
}

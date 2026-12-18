export function mapHttpErrorMessage(
  status: number,
  fallback: string,
  serverMessage?: string | null,
): string {
  const cleanServer =
    typeof serverMessage === "string" && serverMessage.trim().length > 0 ? serverMessage.trim() : "";

  if (status === 401) {
    return "Your session ended. Please sign in again to continue.";
  }

  if (status === 429) {
    return "You are trying a bit quickly. Please pause a moment and try again.";
  }

  if (status === 503) {
    return cleanServer || "This service is temporarily paused right now. Please try again shortly.";
  }

  if (status >= 500) {
    return "Something went wrong on our side. Please try again in a moment.";
  }

  return cleanServer || fallback;
}

export function getResponseErrorMessage(
  response: Pick<Response, "status">,
  data: { error?: unknown; message?: unknown } | null | undefined,
  fallback: string,
): string {
  const rawMessage =
    typeof data?.error === "string"
      ? data.error
      : typeof data?.message === "string"
        ? data.message
        : undefined;
  return mapHttpErrorMessage(response.status, fallback, rawMessage);
}

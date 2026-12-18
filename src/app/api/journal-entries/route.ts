import { NextResponse } from "next/server";
import {
  createJournalPreview,
  decryptJournalEntryPayload,
  encryptJournalEntryPayload,
  generateJournalEntryId,
  hasJournalEncryptionConfig,
  JournalDecryptionError,
  JournalEncryptionConfigError,
} from "@/lib/crypto/journal-encryption";
import { checkRateLimit, RATE_LIMIT_UNAVAILABLE_MESSAGE } from "@/lib/rate-limit";
import { verifySameOrigin } from "@/lib/supabase/origin";
import { createSupabaseRouteClient, hasSupabaseConfig } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

const MAX_TITLE_LENGTH = 160;
const MAX_CONTENT_LENGTH = 50_000;
const DEFAULT_PAGE_LIMIT = 15;
const MAX_PAGE_LIMIT = 50;
const CANONICAL_UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type JournalRow = {
  id: string;
  user_id: string;
  ciphertext: string;
  iv: string;
  auth_tag: string;
  encryption_key_version: string;
  created_at: string;
  updated_at: string;
};

function jsonPrivate(body: unknown, init?: ResponseInit) {
  const response = NextResponse.json(body, init);
  response.headers.set("Cache-Control", "private, no-store, max-age=0");
  response.headers.set("Pragma", "no-cache");
  return response;
}

function fail(status = 500, message = "Unable to complete this request.") {
  return jsonPrivate({ error: message }, { status });
}

async function authorizeOwner(request: Request) {
  if (!hasSupabaseConfig()) {
    return { ok: false as const, error: fail(503, "Authentication is not configured.") };
  }

  const { supabase, applyCookies } = await createSupabaseRouteClient(request);
  const { data: userData, error: authError } = await supabase.auth.getUser();
  const user = userData?.user;

  if (authError || !user) {
    return {
      ok: false as const,
      error: applyCookies(jsonPrivate({ error: "Authentication required." }, { status: 401 })),
    };
  }
  if (!user.email_confirmed_at) {
    return {
      ok: false as const,
      error: applyCookies(jsonPrivate({ error: "Verified email required." }, { status: 403 })),
    };
  }

  const [{ data: access }, { data: profile }] = await Promise.all([
    supabase.from("user_access").select("account_status").eq("user_id", user.id).maybeSingle(),
    supabase.from("profiles").select("onboarding_completed").eq("user_id", user.id).maybeSingle(),
  ]);

  if (!access || access.account_status !== "active") {
    return {
      ok: false as const,
      error: applyCookies(jsonPrivate({ error: "Account unavailable." }, { status: 403 })),
    };
  }
  if (!profile?.onboarding_completed) {
    return {
      ok: false as const,
      error: applyCookies(jsonPrivate({ error: "Complete onboarding first." }, { status: 403 })),
    };
  }

  if (!hasJournalEncryptionConfig()) {
    console.error("[journal] Encryption key configuration is missing or invalid.");
    return {
      ok: false as const,
      error: applyCookies(
        jsonPrivate(
          { error: "Journal encryption is not configured on the server. Please contact support." },
          { status: 503 },
        ),
      ),
    };
  }

  return {
    ok: true as const,
    id: user.id,
    supabase,
    applyCookies: <T extends NextResponse>(res: T): T => {
      const withCookies = applyCookies(res);
      withCookies.headers.set("Cache-Control", "private, no-store, max-age=0");
      withCookies.headers.set("Pragma", "no-cache");
      return withCookies;
    },
  };
}

function validateTitleAndContent(rawTitle: unknown, rawContent: unknown) {
  if (rawTitle !== undefined && typeof rawTitle !== "string") {
    return { ok: false as const, error: "Title must be text." };
  }
  if (typeof rawContent !== "string") {
    return { ok: false as const, error: "Journal content is required." };
  }

  const title = (rawTitle ?? "").replace(/\r\n/g, "\n").trim();
  const content = rawContent.replace(/\r\n/g, "\n");

  if (title.length > MAX_TITLE_LENGTH) {
    return { ok: false as const, error: `Title must be ${MAX_TITLE_LENGTH} characters or fewer.` };
  }
  if (content.trim().length === 0) {
    return { ok: false as const, error: "Write a few words before saving your entry." };
  }
  if (content.length > MAX_CONTENT_LENGTH) {
    return { ok: false as const, error: `Entry must be ${MAX_CONTENT_LENGTH.toLocaleString()} characters or fewer.` };
  }

  return { ok: true as const, title, content };
}

function isValidId(id: unknown): id is string {
  return typeof id === "string" && id.trim().length > 0 && id.length <= 128;
}

function parseOptionalClientRequestId(raw: unknown): { ok: true; value: string | null } | { ok: false } {
  if (raw === undefined) {
    return { ok: true, value: null };
  }
  if (typeof raw !== "string" || !CANONICAL_UUID_REGEX.test(raw)) {
    return { ok: false };
  }
  return { ok: true, value: raw.toLowerCase() };
}

function isUniqueViolationError(error: { code?: unknown; message?: unknown } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "23505") return true;
  return typeof error.message === "string" && /duplicate key|unique constraint|23505/i.test(error.message);
}

function isMissingRetrySchemaError(error: { code?: unknown; message?: unknown } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  return (
    typeof error.message === "string" &&
    (/client_request_id/i.test(error.message) || /schema cache/i.test(error.message))
  );
}

function handleCryptoOrUnknownError(error: unknown) {
  if (error instanceof JournalEncryptionConfigError) {
    console.error("[journal] Encryption configuration error.");
    return fail(503, "Journal encryption is not configured on the server. Please contact support.");
  }
  if (error instanceof JournalDecryptionError) {
    console.error("[journal] Decryption verification failed.");
    return fail(500, "Unable to open this encrypted entry right now.");
  }
  return fail();
}

export async function GET(request: Request) {
  try {
    const me = await authorizeOwner(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`journal-read:${me.id}`, 120, 3600);
    if (rl.unavailable) {
      return me.applyCookies(fail(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many journal requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const url = new URL(request.url);
    const singleId = url.searchParams.get("id");

    if (singleId !== null) {
      if (!isValidId(singleId)) {
        return me.applyCookies(jsonPrivate({ error: "Invalid entry id." }, { status: 400 }));
      }

      const { data, error } = await me.supabase
        .from("journal_entries")
        .select("id, user_id, ciphertext, iv, auth_tag, encryption_key_version, created_at, updated_at")
        .eq("id", singleId.trim())
        .eq("user_id", me.id)
        .maybeSingle();

      if (error) return me.applyCookies(fail());
      if (!data) {
        return me.applyCookies(jsonPrivate({ error: "Journal entry not found." }, { status: 404 }));
      }

      const row = data as JournalRow;
      const plain = await decryptJournalEntryPayload({
        userId: me.id,
        entryId: row.id,
        encrypted: {
          ciphertext: row.ciphertext,
          iv: row.iv,
          authTag: row.auth_tag,
          encryptionKeyVersion: row.encryption_key_version,
        },
      });

      return me.applyCookies(
        jsonPrivate({
          entry: {
            id: row.id,
            title: plain.title,
            content: plain.content,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          },
        }),
      );
    }

    const rawLimit = url.searchParams.get("limit");
    const rawOffset = url.searchParams.get("offset");
    const limit = rawLimit ? Number(rawLimit) : DEFAULT_PAGE_LIMIT;
    const offset = rawOffset ? Number(rawOffset) : 0;

    if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_LIMIT || !Number.isInteger(offset) || offset < 0) {
      return me.applyCookies(jsonPrivate({ error: "Invalid pagination parameters." }, { status: 400 }));
    }

    const { data, error } = await me.supabase
      .from("journal_entries")
      .select("id, user_id, ciphertext, iv, auth_tag, encryption_key_version, created_at, updated_at")
      .eq("user_id", me.id)
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(offset, offset + limit);

    if (error) return me.applyCookies(fail());

    const rows = (data ?? []) as JournalRow[];
    const hasMore = rows.length > limit;
    const pageRows = hasMore ? rows.slice(0, limit) : rows;

    const entries = await Promise.all(
      pageRows.map(async (row) => {
        const plain = await decryptJournalEntryPayload({
          userId: me.id,
          entryId: row.id,
          encrypted: {
            ciphertext: row.ciphertext,
            iv: row.iv,
            authTag: row.auth_tag,
            encryptionKeyVersion: row.encryption_key_version,
          },
        });
        return {
          id: row.id,
          title: plain.title,
          preview: createJournalPreview(plain.content),
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        };
      }),
    );

    return me.applyCookies(jsonPrivate({ entries, hasMore }));
  } catch (error) {
    return handleCryptoOrUnknownError(error);
  }
}

export async function POST(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const me = await authorizeOwner(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`journal-create:${me.id}`, 30, 3600);
    if (rl.unavailable) {
      return me.applyCookies(fail(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Please wait before creating another entry." }, { status: 429 }),
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return me.applyCookies(jsonPrivate({ error: "Invalid JSON." }, { status: 400 }));
    }

    const allowedPostKeys = new Set(["title", "content", "clientRequestId"]);
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).some((k) => !allowedPostKeys.has(k))
    ) {
      return me.applyCookies(jsonPrivate({ error: "Invalid journal entry payload." }, { status: 400 }));
    }

    const input = body as { title?: unknown; content?: unknown; clientRequestId?: unknown };
    const parsedClientRequestId = parseOptionalClientRequestId(input.clientRequestId);
    if (!parsedClientRequestId.ok) {
      return me.applyCookies(jsonPrivate({ error: "Invalid request identifier." }, { status: 400 }));
    }

    const validated = validateTitleAndContent(input.title, input.content);
    if (!validated.ok) {
      return me.applyCookies(jsonPrivate({ error: validated.error }, { status: 400 }));
    }

    const entryId = generateJournalEntryId();
    const encrypted = await encryptJournalEntryPayload({
      userId: me.id,
      entryId,
      payload: { title: validated.title, content: validated.content },
    });

    const insertRow: {
      id: string;
      user_id: string;
      ciphertext: string;
      iv: string;
      auth_tag: string;
      encryption_key_version: string;
      client_request_id?: string;
    } = {
      id: entryId,
      user_id: me.id,
      ciphertext: encrypted.ciphertext,
      iv: encrypted.iv,
      auth_tag: encrypted.authTag,
      encryption_key_version: encrypted.encryptionKeyVersion,
    };
    if (parsedClientRequestId.value !== null) {
      insertRow.client_request_id = parsedClientRequestId.value;
    }

    const { data, error } = await me.supabase
      .from("journal_entries")
      .insert(insertRow)
      .select("id, created_at, updated_at")
      .single();

    if (error && parsedClientRequestId.value !== null && isUniqueViolationError(error)) {
      const { data: existingData, error: lookupError } = await me.supabase
        .from("journal_entries")
        .select("id, user_id, ciphertext, iv, auth_tag, encryption_key_version, created_at, updated_at")
        .eq("user_id", me.id)
        .eq("client_request_id", parsedClientRequestId.value)
        .maybeSingle();

      if (lookupError || !existingData) {
        return me.applyCookies(
          fail(500, "Unable to confirm whether this entry was saved. Please refresh your journal."),
        );
      }

      const existingRow = existingData as JournalRow;
      const existingPlain = await decryptJournalEntryPayload({
        userId: me.id,
        entryId: existingRow.id,
        encrypted: {
          ciphertext: existingRow.ciphertext,
          iv: existingRow.iv,
          authTag: existingRow.auth_tag,
          encryptionKeyVersion: existingRow.encryption_key_version,
        },
      });

      if (existingPlain.title !== validated.title || existingPlain.content !== validated.content) {
        return me.applyCookies(
          jsonPrivate(
            {
              error:
                "A different reflection has already been saved for this request. Review your journal or start a new entry.",
              code: "CREATE_CONFLICT",
            },
            { status: 409 },
          ),
        );
      }

      return me.applyCookies(
        jsonPrivate(
          {
            entry: {
              id: existingRow.id,
              title: existingPlain.title,
              content: existingPlain.content,
              preview: createJournalPreview(existingPlain.content),
              createdAt: existingRow.created_at,
              updatedAt: existingRow.updated_at,
            },
          },
          { status: 200 },
        ),
      );
    }

    if (error && parsedClientRequestId.value !== null && isMissingRetrySchemaError(error)) {
      console.error("[journal] Journal save schema is temporarily unavailable.");
      return me.applyCookies(
        fail(503, "Journal saving is temporarily paused during a database update. Please try again shortly."),
      );
    }

    if (error || !data) return me.applyCookies(fail());

    return me.applyCookies(
      jsonPrivate(
        {
          entry: {
            id: data.id,
            title: validated.title,
            content: validated.content,
            preview: createJournalPreview(validated.content),
            createdAt: data.created_at,
            updatedAt: data.updated_at,
          },
        },
        { status: 201 },
      ),
    );
  } catch (error) {
    return handleCryptoOrUnknownError(error);
  }
}

export async function PATCH(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const me = await authorizeOwner(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`journal-update:${me.id}`, 180, 3600);
    if (rl.unavailable) {
      return me.applyCookies(fail(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many save requests. Please pause for a moment." }, { status: 429 }),
      );
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return me.applyCookies(jsonPrivate({ error: "Invalid JSON." }, { status: 400 }));
    }

    const allowedKeys = new Set(["id", "title", "content", "expectedUpdatedAt"]);
    if (
      !body ||
      typeof body !== "object" ||
      Array.isArray(body) ||
      Object.keys(body).some((k) => !allowedKeys.has(k))
    ) {
      return me.applyCookies(jsonPrivate({ error: "Invalid journal update payload." }, { status: 400 }));
    }

    const b = body as { id?: unknown; title?: unknown; content?: unknown; expectedUpdatedAt?: unknown };
    if (!isValidId(b.id)) {
      return me.applyCookies(jsonPrivate({ error: "Valid entry id is required." }, { status: 400 }));
    }
    if (typeof b.expectedUpdatedAt !== "string" || Number.isNaN(Date.parse(b.expectedUpdatedAt))) {
      return me.applyCookies(jsonPrivate({ error: "Missing entry version timestamp." }, { status: 400 }));
    }

    const validated = validateTitleAndContent(b.title, b.content);
    if (!validated.ok) {
      return me.applyCookies(jsonPrivate({ error: validated.error }, { status: 400 }));
    }

    const entryId = b.id.trim();
    const { data: existingData, error: fetchError } = await me.supabase
      .from("journal_entries")
      .select("id, user_id, ciphertext, iv, auth_tag, encryption_key_version, created_at, updated_at")
      .eq("id", entryId)
      .eq("user_id", me.id)
      .maybeSingle();

    if (fetchError) return me.applyCookies(fail());
    if (!existingData) {
      return me.applyCookies(jsonPrivate({ error: "Journal entry not found." }, { status: 404 }));
    }

    const existing = existingData as JournalRow;
    const existingPlain = await decryptJournalEntryPayload({
      userId: me.id,
      entryId: existing.id,
      encrypted: {
        ciphertext: existing.ciphertext,
        iv: existing.iv,
        authTag: existing.auth_tag,
        encryptionKeyVersion: existing.encryption_key_version,
      },
    });

    if (new Date(existing.updated_at).getTime() !== new Date(b.expectedUpdatedAt).getTime()) {
      return me.applyCookies(
        jsonPrivate(
          {
            error: "This entry was saved in another tab or session. Review the latest version before overwriting.",
            code: "CONFLICT",
            latestEntry: {
              id: existing.id,
              title: existingPlain.title,
              content: existingPlain.content,
              createdAt: existing.created_at,
              updatedAt: existing.updated_at,
            },
          },
          { status: 409 },
        ),
      );
    }

    const encrypted = await encryptJournalEntryPayload({
      userId: me.id,
      entryId: existing.id,
      payload: { title: validated.title, content: validated.content },
    });

    const nextUpdatedAt = new Date(
      Math.max(Date.now(), new Date(existing.updated_at).getTime() + 1),
    ).toISOString();

    const { data: updatedData, error: updateError } = await me.supabase
      .from("journal_entries")
      .update({
        ciphertext: encrypted.ciphertext,
        iv: encrypted.iv,
        auth_tag: encrypted.authTag,
        encryption_key_version: encrypted.encryptionKeyVersion,
        updated_at: nextUpdatedAt,
      })
      .eq("id", existing.id)
      .eq("user_id", me.id)
      .eq("updated_at", existing.updated_at)
      .select("id, created_at, updated_at")
      .maybeSingle();

    if (updateError) return me.applyCookies(fail());

    if (!updatedData) {
      const { data: latestData } = await me.supabase
        .from("journal_entries")
        .select("id, user_id, ciphertext, iv, auth_tag, encryption_key_version, created_at, updated_at")
        .eq("id", existing.id)
        .eq("user_id", me.id)
        .maybeSingle();

      if (!latestData) {
        return me.applyCookies(jsonPrivate({ error: "Journal entry not found." }, { status: 404 }));
      }
      const latestRow = latestData as JournalRow;
      const latestPlain = await decryptJournalEntryPayload({
        userId: me.id,
        entryId: latestRow.id,
        encrypted: {
          ciphertext: latestRow.ciphertext,
          iv: latestRow.iv,
          authTag: latestRow.auth_tag,
          encryptionKeyVersion: latestRow.encryption_key_version,
        },
      });
      return me.applyCookies(
        jsonPrivate(
          {
            error: "This entry was saved in another tab or session. Review the latest version before overwriting.",
            code: "CONFLICT",
            latestEntry: {
              id: latestRow.id,
              title: latestPlain.title,
              content: latestPlain.content,
              createdAt: latestRow.created_at,
              updatedAt: latestRow.updated_at,
            },
          },
          { status: 409 },
        ),
      );
    }

    return me.applyCookies(
      jsonPrivate({
        entry: {
          id: updatedData.id,
          title: validated.title,
          content: validated.content,
          preview: createJournalPreview(validated.content),
          createdAt: updatedData.created_at,
          updatedAt: updatedData.updated_at,
        },
      }),
    );
  } catch (error) {
    return handleCryptoOrUnknownError(error);
  }
}

export async function DELETE(request: Request) {
  if (!verifySameOrigin(request)) {
    return jsonPrivate({ error: "Invalid request origin." }, { status: 403 });
  }

  try {
    const me = await authorizeOwner(request);
    if (!me.ok) return me.error;

    const rl = await checkRateLimit(`journal-delete:${me.id}`, 30, 3600);
    if (rl.unavailable) {
      return me.applyCookies(fail(503, RATE_LIMIT_UNAVAILABLE_MESSAGE));
    }
    if (rl.limited) {
      return me.applyCookies(
        jsonPrivate({ error: "Too many deletion requests. Please wait a moment." }, { status: 429 }),
      );
    }

    const id = new URL(request.url).searchParams.get("id");
    if (!isValidId(id)) {
      return me.applyCookies(jsonPrivate({ error: "Valid entry id required." }, { status: 400 }));
    }

    const { data, error } = await me.supabase
      .from("journal_entries")
      .delete()
      .eq("id", id.trim())
      .eq("user_id", me.id)
      .select("id");

    if (error) return me.applyCookies(fail());
    if (!data || data.length === 0) {
      return me.applyCookies(jsonPrivate({ error: "Journal entry not found." }, { status: 404 }));
    }

    return me.applyCookies(jsonPrivate({ ok: true }));
  } catch (error) {
    return handleCryptoOrUnknownError(error);
  }
}

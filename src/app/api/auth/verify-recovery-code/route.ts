import { NextResponse } from "next/server";
import { isEmailOnAllowedDomain } from "@/lib/allowed-email-domains";
import { createClient } from "@/lib/supabase/server";

const GENERIC_CODE_ERROR = "That code is incorrect or has expired.";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function rejectRecoverySession(
  supabase: Awaited<ReturnType<typeof createClient>>,
) {
  const { error: signOutError } = await supabase.auth.signOut({
    scope: "local",
  });
  if (signOutError) {
    console.error("Failed to clear a rejected recovery session");
  }
  return json({ error: GENERIC_CODE_ERROR }, 401);
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: GENERIC_CODE_ERROR }, 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: GENERIC_CODE_ERROR }, 400);
  }

  const { email, token } = body as Record<string, unknown>;
  if (typeof email !== "string" || typeof token !== "string") {
    return json({ error: GENERIC_CODE_ERROR }, 400);
  }

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedToken = token.trim();
  if (!normalizedEmail || !normalizedToken) {
    return json({ error: GENERIC_CODE_ERROR }, 400);
  }

  if (!isEmailOnAllowedDomain(normalizedEmail)) {
    return json({ error: GENERIC_CODE_ERROR }, 401);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.verifyOtp({
    email: normalizedEmail,
    token: normalizedToken,
    type: "recovery",
  });

  if (error || !data.user) {
    return json({ error: GENERIC_CODE_ERROR }, 401);
  }

  const authEmail = data.user.email?.trim().toLowerCase() ?? "";
  if (!authEmail || !isEmailOnAllowedDomain(authEmail)) {
    return rejectRecoverySession(supabase);
  }

  const { data: profile, error: profileError } = await supabase
    .from("users")
    .select("email, is_active")
    .eq("id", data.user.id)
    .maybeSingle();

  if (
    profileError ||
    !profile ||
    !profile.is_active ||
    profile.email.trim().toLowerCase() !== authEmail ||
    !isEmailOnAllowedDomain(profile.email)
  ) {
    return rejectRecoverySession(supabase);
  }

  return json({ success: true });
}

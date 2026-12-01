import { NextResponse } from "next/server";
import { isEmailOnAllowedDomain } from "@/lib/allowed-email-domains";
import { createClient } from "@/lib/supabase/server";

const GENERIC_SIGN_IN_ERROR = "Incorrect email or password.";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

async function rejectSignedInSession(
  supabase: Awaited<ReturnType<typeof createClient>>,
) {
  const { error: signOutError } = await supabase.auth.signOut({
    scope: "local",
  });
  if (signOutError) {
    console.error("Failed to clear a rejected password sign-in session");
  }
  return json({ error: GENERIC_SIGN_IN_ERROR }, 401);
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: GENERIC_SIGN_IN_ERROR }, 400);
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return json({ error: GENERIC_SIGN_IN_ERROR }, 400);
  }

  const { email, password } = body as Record<string, unknown>;
  if (typeof email !== "string" || typeof password !== "string") {
    return json({ error: GENERIC_SIGN_IN_ERROR }, 400);
  }

  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !password) {
    return json({ error: GENERIC_SIGN_IN_ERROR }, 400);
  }

  if (!isEmailOnAllowedDomain(normalizedEmail)) {
    return json({ error: GENERIC_SIGN_IN_ERROR }, 401);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: normalizedEmail,
    password,
  });

  if (error || !data.user) {
    return json({ error: GENERIC_SIGN_IN_ERROR }, 401);
  }

  const authEmail = data.user.email?.trim().toLowerCase() ?? "";
  if (
    !authEmail ||
    !data.user.email_confirmed_at ||
    !isEmailOnAllowedDomain(authEmail)
  ) {
    return rejectSignedInSession(supabase);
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
    return rejectSignedInSession(supabase);
  }

  return json({ success: true });
}

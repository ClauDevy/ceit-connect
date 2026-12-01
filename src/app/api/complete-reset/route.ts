import { NextResponse } from "next/server";
import { isEmailOnAllowedDomain } from "@/lib/allowed-email-domains";
import { createClient, createServiceRoleClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  if (!isEmailOnAllowedDomain(user.email)) {
    const { error: signOutError } = await supabase.auth.signOut({
      scope: "local",
    });
    if (signOutError) {
      console.error("Failed to clear a disallowed-domain recovery session");
    }
    return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  }

  const { password } = await request.json();
  if (!password || password.length < 8) {
    return NextResponse.json(
      { error: "Password must be at least 8 characters" },
      { status: 400 }
    );
  }

  const { error: pwError } = await supabase.auth.updateUser({ password });
  if (pwError) {
    return NextResponse.json({ error: pwError.message }, { status: 500 });
  }

  const adminClient = await createServiceRoleClient();
  const { error: flagError } = await adminClient
    .from("users")
    .update({ password_set: true })
    .eq("id", user.id);

  if (flagError) {
    return NextResponse.json({ error: flagError.message }, { status: 500 });
  }

  return NextResponse.json({ success: true });
}
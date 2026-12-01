import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isEmailOnAllowedDomain } from "@/lib/allowed-email-domains";

// Supabase auth sessions expire and need refreshing. Without this,
// users would get randomly logged out. This runs on every request
// before the page renders (wired up via the root middleware.ts).
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Refreshes the session if expired. Required for Server Components,
  // which can't set cookies themselves.
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error && error.name !== "AuthSessionMissingError") {
    console.error("Failed to refresh the Supabase session:", error);
  }

  // Clear sessions whose email is outside ALLOWED_EMAIL_DOMAINS without
  // redirecting here (page/route guards handle gating, avoiding /login loops).
  if (user && !isEmailOnAllowedDomain(user.email)) {
    const { error: signOutError } = await supabase.auth.signOut({
      scope: "local",
    });
    if (signOutError) {
      console.error(
        "Failed to clear a disallowed-domain Supabase session:",
        signOutError
      );
    }
  }

  return supabaseResponse;
}

import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createServerClient: vi.fn(),
}));

vi.mock("@supabase/ssr", () => ({
  createServerClient: mocks.createServerClient,
}));

import { updateSession } from "./middleware";

function setupSupabase(user: { id: string; email?: string | null } | null) {
  const getUser = vi.fn().mockResolvedValue({ data: { user }, error: null });
  const signOut = vi.fn().mockResolvedValue({ error: null });
  mocks.createServerClient.mockReturnValue({
    auth: { getUser, signOut },
  });
  return { getUser, signOut };
}

describe("updateSession allowed-domain cleanup", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
    vi.stubEnv("ALLOWED_EMAIL_DOMAINS", "cvsu.edu.ph");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("keeps sessions on an allowed domain", async () => {
    const { signOut } = setupSupabase({
      id: "user-1",
      email: "member@cvsu.edu.ph",
    });

    const response = await updateSession(
      new NextRequest("http://localhost/home"),
    );

    expect(signOut).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("signs out disallowed-domain sessions locally without redirecting (no /login loop)", async () => {
    const { signOut } = setupSupabase({
      id: "user-1",
      email: "member@gmail.com",
    });

    const response = await updateSession(
      new NextRequest("http://localhost/login"),
    );

    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("fails closed and clears cookies when ALLOWED_EMAIL_DOMAINS is unset", async () => {
    delete process.env.ALLOWED_EMAIL_DOMAINS;
    const { signOut } = setupSupabase({
      id: "user-1",
      email: "member@cvsu.edu.ph",
    });

    const response = await updateSession(
      new NextRequest("http://localhost/home"),
    );

    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });

  it("does not sign out when there is no active session on /login", async () => {
    const { signOut } = setupSupabase(null);

    const response = await updateSession(
      new NextRequest("http://localhost/login"),
    );

    expect(signOut).not.toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
  });
});

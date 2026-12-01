import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

import { POST } from "./route";

function makeClient(options?: {
  verifyError?: { message: string } | null;
  user?: { id: string; email?: string | null } | null;
  profile?: { email: string; is_active: boolean } | null;
  profileError?: { message: string } | null;
}) {
  const user =
    options && "user" in options
      ? options.user
      : { id: "user-1", email: "member@cvsu.edu.ph" };
  const verifyOtp = vi.fn().mockResolvedValue({
    data: { user },
    error: options?.verifyError ?? null,
  });
  const signOut = vi.fn().mockResolvedValue({ error: null });
  const maybeSingle = vi.fn().mockResolvedValue({
    data:
      options && "profile" in options
        ? options.profile
        : { email: "member@cvsu.edu.ph", is_active: true },
    error: options?.profileError ?? null,
  });
  const eq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));

  mocks.createClient.mockResolvedValue({
    auth: { verifyOtp, signOut },
    from,
  });
  return { verifyOtp, signOut };
}

function makeRequest(body: unknown) {
  return new Request("http://localhost/api/auth/verify-recovery-code", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/auth/verify-recovery-code", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("ALLOWED_EMAIL_DOMAINS", "cvsu.edu.ph");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects disallowed domains before calling verifyOtp with generic copy", async () => {
    const { verifyOtp } = makeClient();
    const response = await POST(
      makeRequest({ email: "member@gmail.com", token: "123456" }),
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "That code is incorrect or has expired.",
    });
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("fails closed when ALLOWED_EMAIL_DOMAINS is unset", async () => {
    delete process.env.ALLOWED_EMAIL_DOMAINS;
    const { verifyOtp } = makeClient();
    const response = await POST(
      makeRequest({ email: "member@cvsu.edu.ph", token: "123456" }),
    );

    expect(response.status).toBe(401);
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it("verifies an active matching allowed-domain user", async () => {
    const { verifyOtp, signOut } = makeClient();
    const response = await POST(
      makeRequest({ email: " Member@CvSU.edu.ph ", token: " 123456 " }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(verifyOtp).toHaveBeenCalledWith({
      email: "member@cvsu.edu.ph",
      token: "123456",
      type: "recovery",
    });
    expect(signOut).not.toHaveBeenCalled();
  });

  it("clears the local session when the verified user is inactive or outside allowed domains", async () => {
    const { signOut } = makeClient({
      profile: { email: "member@cvsu.edu.ph", is_active: false },
    });
    const response = await POST(
      makeRequest({ email: "member@cvsu.edu.ph", token: "123456" }),
    );

    expect(response.status).toBe(401);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});

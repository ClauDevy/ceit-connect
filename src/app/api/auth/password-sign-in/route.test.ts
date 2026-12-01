import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
}));

import { POST } from "./route";

type UserFixture = {
  id: string;
  email?: string | null;
  email_confirmed_at?: string | null;
};

function makeClient(options?: {
  signInError?: { message: string } | null;
  user?: UserFixture | null;
  profile?: { email: string; is_active: boolean } | null;
  profileError?: { message: string } | null;
  signOutError?: { message: string } | null;
}) {
  const user =
    options && "user" in options
      ? options.user
      : {
          id: "user-1",
          email: "member@cvsu.edu.ph",
          email_confirmed_at: "2026-10-26T00:00:00Z",
        };
  const signInWithPassword = vi.fn().mockResolvedValue({
    data: { user },
    error: options?.signInError ?? null,
  });
  const signOut = vi.fn().mockResolvedValue({
    error: options?.signOutError ?? null,
  });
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

  const client = {
    auth: { signInWithPassword, signOut },
    from,
  };
  mocks.createClient.mockResolvedValue(client);
  return { client, signInWithPassword, signOut, from };
}

function makeRequest(body: unknown) {
  return new Request("http://localhost/api/auth/password-sign-in", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/auth/password-sign-in", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("ALLOWED_EMAIL_DOMAINS", "cvsu.edu.ph");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects disallowed domains before calling Supabase Auth with a generic error", async () => {
    const { signInWithPassword } = makeClient();
    const response = await POST(
      makeRequest({ email: "member@gmail.com", password: "secret-password" }),
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      error: "Incorrect email or password.",
    });
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it.each([undefined, "", " , "])(
    "fails closed when ALLOWED_EMAIL_DOMAINS is %j",
    async (value) => {
      if (value === undefined) delete process.env.ALLOWED_EMAIL_DOMAINS;
      else vi.stubEnv("ALLOWED_EMAIL_DOMAINS", value);

      const { signInWithPassword } = makeClient();
      const response = await POST(
        makeRequest({ email: "member@cvsu.edu.ph", password: "secret-password" }),
      );

      expect(response.status).toBe(401);
      expect(signInWithPassword).not.toHaveBeenCalled();
    },
  );

  it("rejects malformed bodies with a generic 400 error", async () => {
    const { signInWithPassword } = makeClient();
    const response = await POST(
      makeRequest({ email: 123, password: "secret-password" }),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Incorrect email or password.",
    });
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it("signs in an active, confirmed, matching allowed-domain user", async () => {
    const { signInWithPassword, signOut } = makeClient();
    const response = await POST(
      makeRequest({ email: " Member@CvSU.edu.ph ", password: "secret-password" }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ success: true });
    expect(signInWithPassword).toHaveBeenCalledWith({
      email: "member@cvsu.edu.ph",
      password: "secret-password",
    });
    expect(signOut).not.toHaveBeenCalled();
  });

  it.each([
    ["unconfirmed email", { user: { id: "user-1", email: "member@cvsu.edu.ph", email_confirmed_at: null } }],
    ["missing profile", { profile: null }],
    ["inactive profile", { profile: { email: "member@cvsu.edu.ph", is_active: false } }],
    ["mismatched profile email", { profile: { email: "other@cvsu.edu.ph", is_active: true } }],
    ["disallowed auth email", { user: { id: "user-1", email: "member@gmail.com", email_confirmed_at: "2026-10-26T00:00:00Z" } }],
  ])("clears the local session and returns generic 401 on %s", async (_label, fixture) => {
    const { signOut } = makeClient(fixture);
    const response = await POST(
      makeRequest({ email: "member@cvsu.edu.ph", password: "secret-password" }),
    );

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      error: "Incorrect email or password.",
    });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});

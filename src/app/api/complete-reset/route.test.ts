import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  createServiceRoleClient: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: mocks.createClient,
  createServiceRoleClient: mocks.createServiceRoleClient,
}));

import { POST } from "./route";

describe("POST /api/complete-reset domain guard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("ALLOWED_EMAIL_DOMAINS", "cvsu.edu.ph");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("clears the local session and returns 401 when the session email is outside ALLOWED_EMAIL_DOMAINS", async () => {
    const signOut = vi.fn().mockResolvedValue({ error: null });
    const updateUser = vi.fn();
    mocks.createClient.mockResolvedValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({
          data: { user: { id: "user-1", email: "member@gmail.com" } },
          error: null,
        }),
        signOut,
        updateUser,
      },
    });

    const response = await POST(
      new Request("http://localhost/api/complete-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "new-password-123" }),
      }),
    );

    expect(response.status).toBe(401);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(updateUser).not.toHaveBeenCalled();
    expect(mocks.createServiceRoleClient).not.toHaveBeenCalled();
  });
});

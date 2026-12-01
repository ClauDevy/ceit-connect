// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("@/components/shared/motion", () => ({
  Collapse: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
    open ? <div>{children}</div> : null,
  SectionEnter: ({ children, ...props }: React.HTMLAttributes<HTMLElement>) =>
    <section {...props}>{children}</section>,
}));

import { HelpManual, isSafeHelpHref } from "@/components/help/help-manual";
import { getHelpManualForRole, type HelpManualPayload } from "@/lib/help-manual";

const scrollIntoView = vi.fn();

beforeEach(() => {
  scrollIntoView.mockReset();
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: vi.fn().mockReturnValue({ matches: false }),
  });
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: scrollIntoView,
  });
});

afterEach(cleanup);

describe("Help manual interactions", () => {
  it("opens only Quick start on the mobile accordion initially", () => {
    render(<HelpManual manual={getHelpManualForRole("Member")} />);

    expect(screen.getByRole("button", { name: /Quick start/i }).getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("button", { name: /Your tasks/i }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("button", { name: /FAQ & troubleshooting/i }).getAttribute("aria-expanded")).toBe("false");
  });

  it("opens a jump target before scrolling to its sticky-header offset anchor", async () => {
    render(<HelpManual manual={getHelpManualForRole("Member")} />);

    fireEvent.click(screen.getAllByRole("link", { name: /^Notifications/ })[0]);

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /^Notifications\b/i }).getAttribute("aria-expanded")).toBe("true");
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
      expect(document.activeElement).toBe(document.getElementById("notifications"));
    });
    expect(document.getElementById("notifications")?.className).toContain("scroll-mt-24");
  });

  it("searches only allowed FAQs without case sensitivity and opens the result", async () => {
    render(<HelpManual manual={getHelpManualForRole("Admin")} />);

    fireEvent.change(screen.getByLabelText("Search the help center"), {
      target: { value: "ACTIVITY LOG" },
    });

    await waitFor(() => {
      const matches = screen.getAllByRole("button", { name: "How long does the Activity Log keep entries?" });
      expect(matches.every((button) => button.getAttribute("aria-expanded") === "true")).toBe(true);
    });
    expect(screen.getByText("In the guides")).toBeTruthy();
  });

  // The page renders every guide twice: a phone copy (ids end in "-m", shown below the md
  // breakpoint) and a desktop copy ("-d", shown from md up). happy-dom does not run Tailwind, so
  // we stand in for those responsive styles by reporting layout boxes for the visible copy only.
  it.each([
    ["phone", "m"],
    ["desktop", "d"],
  ] as const)("jumps to and focuses the %s copy of the block and keeps the search", async (_label, suffix) => {
    const layout = vi
      .spyOn(HTMLElement.prototype, "getClientRects")
      .mockImplementation(function (this: HTMLElement) {
        return (this.id.endsWith(`-${suffix}`) ? [{}] : []) as unknown as DOMRectList;
      });
    try {
      render(<HelpManual manual={getHelpManualForRole("Member")} />);

      fireEvent.change(screen.getByLabelText("Search the help center"), {
        target: { value: "add to home screen" },
      });
      fireEvent.click(screen.getAllByRole("link", { name: /On an iPhone/ })[0]);

      const expectedId = `quick-start--on-an-iphone-safari-${suffix}`;
      await waitFor(() => {
        expect(screen.getByRole("button", { name: /^Quick start\b/i }).getAttribute("aria-expanded")).toBe("true");
        expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
      });
      expect(document.activeElement?.id).toBe(expectedId);
      expect((scrollIntoView.mock.contexts.at(-1) as HTMLElement).id).toBe(expectedId);
      expect((screen.getByLabelText("Search the help center") as HTMLInputElement).value).toBe("add to home screen");
    } finally {
      layout.mockRestore();
    }
  });

  it("drops a waiting jump when a newer navigation happens", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      render(<HelpManual manual={getHelpManualForRole("Member")} />);

      fireEvent.change(screen.getByLabelText("Search the help center"), {
        target: { value: "leave request" },
      });
      // "Your tasks" starts closed, so this jump is scheduled to run a moment later.
      fireEvent.click(screen.getAllByRole("link", { name: /Leaving a task/ })[0]);
      // Before it fires, the person taps a topic tile instead.
      fireEvent.click(screen.getAllByRole("link", { name: /^Events/ })[0]);
      act(() => {
        vi.advanceTimersByTime(1000);
      });

      const scrolledTo = scrollIntoView.mock.contexts.map((element) => (element as HTMLElement).id);
      expect(scrolledTo).toContain("events");
      expect(scrolledTo.some((id) => id.startsWith("your-tasks--"))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows a clear empty state and never exposes leadership FAQs to a Member search", () => {
    render(<HelpManual manual={getHelpManualForRole("Member")} />);

    expect(screen.queryByText("Who can be newly assigned to the President committee?")).toBeNull();
    fireEvent.change(screen.getByLabelText("Search the help center"), {
      target: { value: "PRESIDENT COMMITTEE" },
    });

    expect(screen.getAllByText(/No results for/).length).toBeGreaterThan(0);
    expect(screen.queryByText("Who can be newly assigned to the President committee?")).toBeNull();
  });

  it("clears the search from the clear button", () => {
    render(<HelpManual manual={getHelpManualForRole("Member")} />);

    const input = screen.getByLabelText("Search the help center") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "password" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Clear search" })[0]);

    expect(input.value).toBe("");
  });

  it("finds the important emails and task dependencies entries in Member search", async () => {
    render(<HelpManual manual={getHelpManualForRole("Member")} />);

    const input = screen.getByLabelText("Search the help center");

    fireEvent.change(input, { target: { value: "important emails" } });
    await waitFor(() => {
      const faqButtons = screen.getAllByRole("button", {
        name: "What important emails does CEIT Connect send, and can I turn them off?",
      });
      expect(faqButtons.every((button) => button.getAttribute("aria-expanded") === "true")).toBe(true);
    });
    expect(screen.getAllByRole("link", { name: /Important emails/i }).length).toBeGreaterThan(0);

    fireEvent.change(input, { target: { value: "prerequisite cycles" } });
    await waitFor(() => {
      const faqButtons = screen.getAllByRole("button", { name: "How do task dependencies work?" });
      expect(faqButtons.every((button) => button.getAttribute("aria-expanded") === "true")).toBe(true);
    });
    expect(screen.getAllByRole("link", { name: /Task dependencies/i }).length).toBeGreaterThan(0);
  });

  it("finds Executive Dashboard cards in Admin search and hides them from Member search", async () => {
    const { unmount } = render(<HelpManual manual={getHelpManualForRole("Admin")} />);

    const adminInput = screen.getByLabelText("Search the help center");
    fireEvent.change(adminInput, { target: { value: "needs attention" } });
    await waitFor(() => {
      const faqButtons = screen.getAllByRole("button", {
        name: "What do the Needs attention and Free to take work cards show on the Executive Dashboard?",
      });
      expect(faqButtons.every((button) => button.getAttribute("aria-expanded") === "true")).toBe(true);
    });
    expect(screen.getAllByRole("link", { name: /Requests, dashboard and history/i }).length).toBeGreaterThan(0);

    fireEvent.change(adminInput, { target: { value: "free to take work" } });
    await waitFor(() => {
      expect(
        screen.getAllByRole("button", {
          name: "What do the Needs attention and Free to take work cards show on the Executive Dashboard?",
        }).length,
      ).toBeGreaterThan(0);
    });

    unmount();

    render(<HelpManual manual={getHelpManualForRole("Member")} />);
    fireEvent.change(screen.getByLabelText("Search the help center"), {
      target: { value: "free to take work" },
    });
    expect(screen.getAllByText(/No results for/).length).toBeGreaterThan(0);
    expect(
      screen.queryByText("What do the Needs attention and Free to take work cards show on the Executive Dashboard?"),
    ).toBeNull();
  });
});

describe("Help manual copy boundaries", () => {
  it("uses the approved President rule, Admin-configured retention range, and keeps unverified rollout details off screen", () => {
    const adminCopy = JSON.stringify(getHelpManualForRole("Admin"));

    expect(adminCopy).toContain("Only Admins can be newly assigned. Existing assignments stay unchanged.");
    expect(adminCopy).toContain("between **30 and 730 days**");
    expect(adminCopy).toContain("between 30 and 730 days");
    expect(adminCopy).not.toMatch(/kept for (\*\*)?30 days(\*\*)?\./);
    expect(adminCopy).not.toMatch(/Manila|Asia\/|timezone/i);
    expect(adminCopy).not.toMatch(/grandfathered Member|rename risk/i);
  });

  it("links signed-in users to Settings > Password and keeps the forgot-current-password note", async () => {
    render(<HelpManual manual={getHelpManualForRole("Member")} />);

    const quickStartLinks = screen.getAllByRole("link", { name: "Settings → Password" });
    expect(quickStartLinks.length).toBeGreaterThan(0);
    expect(quickStartLinks.every((link) => link.getAttribute("href") === "/settings#password")).toBe(true);
    expect(screen.getAllByText(/forgot your current password/i).length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText("Search the help center"), {
      target: { value: "forgot password" },
    });

    await waitFor(() => {
      const faqButtons = screen.getAllByRole("button", { name: "I forgot my password." });
      expect(faqButtons.every((button) => button.getAttribute("aria-expanded") === "true")).toBe(true);
    });
    expect(document.body.textContent).not.toContain("(/settings#password)");
  });

  it("keeps signed-out forgot-password wording untouched without a Settings link", () => {
    render(<HelpManual manual={getHelpManualForRole("Member", { signedIn: false })} />);

    expect(screen.queryByRole("link", { name: "Settings → Password" })).toBeNull();
    expect(
      screen.getAllByText(/Tap/i).some((el) =>
        el.textContent?.includes("on the login page, type the code from the reset email"),
      ),
    ).toBe(true);
  });

  it("accepts only single-leading-slash paths and rejects unsafe link targets", () => {
    expect(isSafeHelpHref("/settings#password")).toBe(true);
    expect(isSafeHelpHref("/home")).toBe(true);
    expect(isSafeHelpHref("//evil.test/settings")).toBe(false);
    expect(isSafeHelpHref("/\\evil.test")).toBe(false);
    expect(isSafeHelpHref("http://evil.test")).toBe(false);
    expect(isSafeHelpHref("https://evil.test")).toBe(false);
    expect(isSafeHelpHref("javascript:alert(1)")).toBe(false);

    const customManual: HelpManualPayload = {
      ...getHelpManualForRole("Member"),
      sections: [
        {
          id: "quick-start",
          title: "Quick start",
          blurb: "Links",
          summary: "Link check",
          roles: ["Member"],
          blocks: [
            {
              heading: "Link safety",
              paragraphs: [
                "Good: [Safe link](/settings#password). Bad: [Proto link](//evil.test), [Http link](http://evil.test), [Https link](https://evil.test), [Js link](javascript:alert(1)).",
              ],
            },
          ],
        },
      ],
      faqs: [],
    };

    render(<HelpManual manual={customManual} />);

    expect(screen.getAllByRole("link", { name: "Safe link" })[0].getAttribute("href")).toBe("/settings#password");
    expect(screen.queryByRole("link", { name: "Proto link" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Http link" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Https link" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Js link" })).toBeNull();
    expect(screen.getAllByText(/Proto link/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Js link/).length).toBeGreaterThan(0);
  });
});

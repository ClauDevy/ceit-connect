// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FreeMembersCard } from "@/components/dashboard/executive-dashboard-sections";
import type { FreeMember } from "@/lib/executive-dashboard";

function makeMembers(count: number): FreeMember[] {
  return Array.from({ length: count }, (_, index) => ({
    memberId: `member-${index + 1}`,
    fullName: `Member ${index + 1}`,
    avatarUrl: null,
    role: "Member",
    openTaskCount: index % 3,
  }));
}

afterEach(cleanup);

describe("FreeMembersCard 10-item cap and paging", () => {
  it("pages 5 at a time, caps at 10 with 'and N more', and collapses back to 5", () => {
    render(
      <FreeMembersCard
        hasWorkToTake
        section={{ status: "ready", data: makeMembers(14) }}
      />,
    );

    expect(screen.getByText("14 available")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    expect(screen.getByText("Showing 5 of 14 members")).toBeTruthy();
    expect(screen.queryByText(/and \d+ more/)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Show 5 more/i }));

    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    expect(screen.getByText("Showing 10 of 14 members")).toBeTruthy();
    expect(screen.getByText("and 4 more")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Show \d+ more/i })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Show less/i }));

    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    expect(screen.queryByText("and 4 more")).toBeNull();
  });

  it("shows 'and 1 more' when there are 11 members", () => {
    render(
      <FreeMembersCard
        hasWorkToTake
        section={{ status: "ready", data: makeMembers(11) }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Show 5 more/i }));

    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    expect(screen.getByText("and 1 more")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Show less/i })).toBeTruthy();
  });

  it("shows no 'and N more' when there are exactly 10 members", () => {
    render(
      <FreeMembersCard
        hasWorkToTake
        section={{ status: "ready", data: makeMembers(10) }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Show 5 more/i }));

    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    expect(screen.queryByText(/and \d+ more/)).toBeNull();
    expect(screen.getByRole("button", { name: /Show less/i })).toBeTruthy();
  });

  it("expands to all 8 members with no 'and N more' when under the cap", () => {
    render(
      <FreeMembersCard
        hasWorkToTake
        section={{ status: "ready", data: makeMembers(8) }}
      />,
    );

    expect(screen.getAllByRole("listitem")).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: /Show 3 more/i }));

    expect(screen.getAllByRole("listitem")).toHaveLength(8);
    expect(screen.queryByText(/and \d+ more/)).toBeNull();
    expect(screen.getByRole("button", { name: /Show less/i })).toBeTruthy();
  });
});

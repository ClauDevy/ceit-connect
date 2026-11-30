import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/shared/motion", () => ({
  ChartBarGrow: ({ observeParent, ...props }: ComponentProps<"div"> & {
    observeParent?: boolean;
  }) => <div data-observe-parent={observeParent ? "true" : "false"} {...props} />,
}));
import {
  AttentionCard,
  DeadlinesCard,
  FreeMembersCard,
  attentionCategoryLabel,
} from "./executive-dashboard-sections";

const taskId = "123e4567-e89b-12d3-a456-426614174000";

describe("Executive Dashboard attention links", () => {
  it("links approval work to the existing task route and shows category, committee, and deadline", () => {
    const markup = renderToStaticMarkup(
      <AttentionCard section={{ status: "ready", data: [{
        category: "needs_approval",
        taskId,
        label: "Leave request",
        committeeId: "committee",
        committeeName: "COEXA",
        dueDate: "2026-11-11T16:00:00+08:00",
        sourceCreatedAt: "2026-11-11T10:00:00+08:00",
      }] }} />,
    );
    expect(markup).toContain(`href="/tasks/${taskId}"`);
    expect(markup).toContain("Needs approval · COEXA ·");
    expect(markup).toContain("Leave request");
  });

  it("never links confidential or malformed targets", () => {
    const confidential = renderToStaticMarkup(
      <AttentionCard section={{ status: "ready", data: [{
        category: "overdue", taskId: null, label: "Confidential task",
        committeeId: "committee", committeeName: "COEXA", dueDate: null,
        sourceCreatedAt: "2026-11-11T10:00:00+08:00",
      }] }} />,
    );
    const malformed = renderToStaticMarkup(
      <AttentionCard section={{ status: "ready", data: [{
        category: "overdue", taskId: "bad-target", label: "Visible task",
        committeeId: "committee", committeeName: "COEXA", dueDate: null,
        sourceCreatedAt: "2026-11-11T10:00:00+08:00",
      }] }} />,
    );
    expect(confidential).not.toContain("<a");
    expect(malformed).not.toContain("<a");
  });

  it("uses the validated task id rather than display text to decide whether to link", () => {
    const markup = renderToStaticMarkup(
      <AttentionCard section={{ status: "ready", data: [{
        category: "overdue", taskId, label: "Confidential task",
        committeeId: "committee", committeeName: "COEXA", dueDate: null,
        sourceCreatedAt: "2026-11-11T10:00:00+08:00",
      }] }} />,
    );

    expect(markup).toContain(`href="/tasks/${taskId}"`);
  });

  it.each([
    ["overdue", "Overdue"],
    ["due_in_24_hours", "Due in 24 hours"],
    ["needs_approval", "Needs approval"],
    ["help_wanted", "Help wanted"],
    ["needs_new_owner", "Needs a new owner"],
    ["unassigned", "Unassigned"],
    ["unexpected_reader_value", "Needs attention"],
  ])("maps %s to a safe human-readable label", (readerValue, label) => {
    expect(attentionCategoryLabel(readerValue)).toBe(label);
    expect(attentionCategoryLabel(readerValue)).not.toBe(readerValue);
  });

  it("gives the AttentionCard destructive, warning, or neutral tone from its rows and keeps rows untinted", () => {
    const row = (category: string, id: string | null = taskId) => ({
      category,
      taskId: id,
      label: `Task ${category}`,
      committeeId: "committee",
      committeeName: "COEXA",
      dueDate: null,
      sourceCreatedAt: "2026-11-11T10:00:00+08:00",
    });

    const cardTagOf = (markup: string) =>
      markup.match(/<div data-slot="card"[^>]*>/)?.[0] ?? "";
    const titleBlockOf = (markup: string) =>
      markup.match(/<h2 data-slot="card-title"[\s\S]*?<\/h2>/)?.[0] ?? "";

    const overdueMarkup = renderToStaticMarkup(
      <AttentionCard
        section={{
          status: "ready",
          data: [row("overdue"), row("due_in_24_hours")],
        }}
      />,
    );
    const dueSoonMarkup = renderToStaticMarkup(
      <AttentionCard
        section={{
          status: "ready",
          data: [row("due_in_24_hours"), row("needs_approval")],
        }}
      />,
    );
    const neutralMarkup = renderToStaticMarkup(
      <AttentionCard section={{ status: "ready", data: [row("needs_approval")] }} />,
    );
    const emptyMarkup = renderToStaticMarkup(
      <AttentionCard section={{ status: "ready", data: [] }} />,
    );
    const errorMarkup = renderToStaticMarkup(
      <AttentionCard section={{ status: "error" }} />,
    );

    expect(cardTagOf(overdueMarkup)).toContain("border-destructive/50");
    expect(cardTagOf(overdueMarkup)).toContain("from-destructive/[0.025]");
    expect(cardTagOf(overdueMarkup)).toContain("dark:from-destructive/5");
    expect(cardTagOf(overdueMarkup)).not.toContain("border-warning");
    expect(titleBlockOf(overdueMarkup)).toContain("<svg");
    expect(titleBlockOf(overdueMarkup)).toContain('aria-hidden="true"');
    expect(titleBlockOf(overdueMarkup)).toContain("text-destructive");
    expect(titleBlockOf(overdueMarkup)).toContain("Needs attention");
    expect(overdueMarkup).not.toContain("bg-destructive/5");
    expect(overdueMarkup).toContain("text-destructive");
    expect(overdueMarkup).toContain("Overdue");
    expect(overdueMarkup).toContain("text-warning");
    expect(overdueMarkup).toContain("Due in 24 hours");
    expect(overdueMarkup).not.toContain("-mx-");

    expect(cardTagOf(dueSoonMarkup)).toContain("border-warning/50");
    expect(cardTagOf(dueSoonMarkup)).toContain("from-warning/[0.025]");
    expect(cardTagOf(dueSoonMarkup)).toContain("dark:from-warning/5");
    expect(cardTagOf(dueSoonMarkup)).not.toContain("destructive");
    expect(titleBlockOf(dueSoonMarkup)).toContain("<svg");
    expect(titleBlockOf(dueSoonMarkup)).toContain('aria-hidden="true"');
    expect(titleBlockOf(dueSoonMarkup)).toContain("text-warning");
    expect(titleBlockOf(dueSoonMarkup)).toContain("Needs attention");
    expect(dueSoonMarkup).toContain("text-warning");
    expect(dueSoonMarkup).toContain("Due in 24 hours");

    expect(cardTagOf(neutralMarkup)).not.toContain("destructive");
    expect(cardTagOf(neutralMarkup)).not.toContain("warning");
    expect(titleBlockOf(neutralMarkup)).not.toContain("<svg");

    expect(cardTagOf(emptyMarkup)).not.toContain("destructive");
    expect(cardTagOf(emptyMarkup)).not.toContain("warning");
    expect(titleBlockOf(emptyMarkup)).not.toContain("<svg");

    expect(cardTagOf(errorMarkup)).not.toContain("destructive");
    expect(cardTagOf(errorMarkup)).not.toContain("warning");
    expect(titleBlockOf(errorMarkup)).not.toContain("<svg");
  });

  it("adds hover, press, chevron motion, and focus styling only on linked attention rows", () => {
    const linkedMarkup = renderToStaticMarkup(
      <AttentionCard
        section={{
          status: "ready",
          data: [
            {
              category: "needs_approval",
              taskId,
              label: "Linked task",
              committeeId: "committee",
              committeeName: "COEXA",
              dueDate: null,
              sourceCreatedAt: "2026-11-11T10:00:00+08:00",
            },
          ],
        }}
      />,
    );
    const unlinkedMarkup = renderToStaticMarkup(
      <AttentionCard
        section={{
          status: "ready",
          data: [
            {
              category: "overdue",
              taskId: null,
              label: "Confidential task",
              committeeId: "committee",
              committeeName: "COEXA",
              dueDate: null,
              sourceCreatedAt: "2026-11-11T10:00:00+08:00",
            },
          ],
        }}
      />,
    );

    expect(linkedMarkup).toContain("group ");
    expect(linkedMarkup).toContain("hover:bg-muted/60");
    expect(linkedMarkup).toContain("active:bg-muted");
    expect(linkedMarkup).toContain("motion-safe:active:scale-[0.99]");
    expect(linkedMarkup).toContain("focus-visible:ring-3");
    expect(linkedMarkup).toContain("rounded-lg");
    expect(linkedMarkup).toContain("motion-safe:transition-[background-color,transform]");
    expect(linkedMarkup).toContain("motion-safe:group-hover:translate-x-0.5");
    expect(linkedMarkup).toContain("motion-safe:group-focus-visible:translate-x-0.5");
    expect(linkedMarkup).toContain("motion-safe:transition-transform");

    expect(unlinkedMarkup).not.toContain("<a");
    expect(unlinkedMarkup).not.toContain("hover:bg-muted/60");
    expect(unlinkedMarkup).not.toContain("active:bg-muted");
    expect(unlinkedMarkup).not.toContain("active:scale-[0.99]");
    expect(unlinkedMarkup).not.toContain("focus-visible:ring-3");
    expect(unlinkedMarkup).not.toContain("translate-x-0.5");
  });
});

describe("Executive Dashboard free-member empty state", () => {
  it("does not infer that members are busy from an empty reader result", () => {
    const markup = renderToStaticMarkup(
      <FreeMembersCard section={{ status: "ready", data: [] }} />,
    );

    expect(markup).toContain("No members available to take work.");
    expect(markup).not.toContain("Everyone is busy");
  });

  it("renders one quiet line when there is no work to take and keeps error alerts visible", () => {
    const quietWithPeople = renderToStaticMarkup(
      <FreeMembersCard
        hasWorkToTake={false}
        section={{
          status: "ready",
          data: [
            { memberId: "m1", fullName: "Ada", avatarUrl: null, role: "Member", openTaskCount: 0 },
            { memberId: "m2", fullName: "Ben", avatarUrl: null, role: "Member", openTaskCount: 1 },
          ],
        }}
      />,
    );
    const quietEmpty = renderToStaticMarkup(
      <FreeMembersCard hasWorkToTake={false} section={{ status: "ready", data: [] }} />,
    );
    const quietError = renderToStaticMarkup(
      <FreeMembersCard hasWorkToTake={false} section={{ status: "error" }} />,
    );

    expect(quietWithPeople).toContain("No work needs an owner right now · 2 available to take work.");
    expect(quietWithPeople).not.toContain("Free to take work");
    expect(quietWithPeople).not.toContain('data-slot="card"');

    expect(quietEmpty).toContain("No work needs an owner right now.");
    expect(quietEmpty).not.toContain("Free to take work");
    expect(quietEmpty).not.toContain("available to take work");

    expect(quietError).toContain("Free to take work");
    expect(quietError).toContain("Free members could not be loaded.");
  });
});

describe("Executive Dashboard deadline motion", () => {
  it("observes the visible deadline track when revealing a clipped bar", () => {
    const markup = renderToStaticMarkup(
      <DeadlinesCard
        section={{ status: "ready", data: [{ calendarDate: "2026-11-11", openTaskCount: 1 }] }}
        animate
      />,
    );

    expect(markup).toContain('data-observe-parent="true"');
    expect(markup).toContain("Nov 11");
    expect(markup).not.toContain("Today");
  });
});

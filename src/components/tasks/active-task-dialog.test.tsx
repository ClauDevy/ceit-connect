// @vitest-environment happy-dom

import * as React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ActiveTaskDialog } from "./active-task-dialog";

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    rpc: mocks.rpc,
    from: mocks.from,
  }),
}));

vi.mock("@/components/shared/motion", () => ({
  MotionPresence: ({
    open,
    children,
  }: {
    open: boolean;
    children: React.ReactNode;
  }) => (open ? <>{children}</> : null),
  SectionEnter: ({
    children,
    as = "div",
    ...props
  }: {
    children: React.ReactNode;
    as?: "div" | "section";
    index?: number;
    className?: string;
  }) => {
    const Tag = as;
    return <Tag className={props.className}>{children}</Tag>;
  },
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({
    open,
    children,
  }: {
    open: boolean;
    onOpenChange?: (open: boolean) => void;
    children: React.ReactNode;
  }) => (open ? <div role="dialog">{children}</div> : null),
  DialogContent: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogDescription: ({ children }: { children: React.ReactNode }) => (
    <p>{children}</p>
  ),
  DialogFooter: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogHeader: ({ children }: { children: React.ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: React.ReactNode }) => (
    <h2>{children}</h2>
  ),
}));

vi.mock("@/components/ui/select", () => {
  const SelectContext = React.createContext<{
    value: string | null;
    onValueChange?: (value: string | null) => void;
    items: Array<{ value: string; label: string }>;
  }>({ value: null, items: [] });

  return {
    Select: ({
      value,
      onValueChange,
      items = [],
      children,
    }: {
      value: string | null;
      onValueChange?: (value: string | null) => void;
      items?: Array<{ value: string; label: string }>;
      children: React.ReactNode;
    }) => (
      <SelectContext.Provider value={{ value, onValueChange, items }}>
        {children}
      </SelectContext.Provider>
    ),
    SelectContent: () => null,
    SelectItem: () => null,
    SelectTrigger: (props: React.SelectHTMLAttributes<HTMLSelectElement>) => {
      const ctx = React.useContext(SelectContext);
      return (
        <select
          id={props.id}
          aria-describedby={props["aria-describedby"]}
          value={ctx.value ?? ""}
          onChange={(event) => ctx.onValueChange?.(event.target.value || null)}
        >
          <option value="" />
          {ctx.items.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      );
    },
    SelectValue: () => null,
  };
});

const EVENT_ID = "10000000-0000-4000-8000-000000000001";
const TASK_A_ID = "20000000-0000-4000-8000-000000000001";
const TASK_B_ID = "20000000-0000-4000-8000-000000000002";
const PREREQ_1_ID = "20000000-0000-4000-8000-000000000011";
const PREREQ_2_ID = "20000000-0000-4000-8000-000000000012";
const COMMITTEE_ID = "30000000-0000-4000-8000-000000000001";
const USER_ID = "40000000-0000-4000-8000-000000000001";

function makeTaskDetail(overrides: Record<string, unknown> = {}) {
  return {
    id: TASK_A_ID,
    event_id: EVENT_ID,
    event_name: "CEIT Week",
    event_status: "Active",
    title: "Prepare stage",
    description: "Stage checklist",
    phase: "Preparation",
    status: "To Do",
    effective_priority: "Medium",
    task_type: "Deliverable",
    due_date: "2099-05-10T00:00:00+00:00",
    call_time: null,
    end_time: null,
    created_at: "2026-11-01T00:00:00+00:00",
    updated_at: "2026-11-02T00:00:00.000000+00:00",
    committee_id: COMMITTEE_ID,
    committee_name: "Logistics",
    primary_assignees: [],
    assist_assignees: [],
    is_confidential: false,
    is_masked: false,
    has_dependency: true,
    is_blocked: true,
    dependency_label: "Prerequisite",
    access_list: [],
    phase_complete: false,
    ...overrides,
  };
}

function makeEditControls(dependsOnTaskId: string | null) {
  return {
    can_set_dependency: true,
    can_set_confidentiality: true,
    can_edit_task: true,
    can_assign_people: true,
    can_delete: true,
    can_unassign_self: false,
    self_unassign_block_code: null,
    self_unassign_will_lose_access: false,
    depends_on_task_id: dependsOnTaskId,
    is_confidential: false,
    allowed_viewers: [],
    dependency_options: [],
    viewer_options: [],
    primary_assignees: [],
    assist_assignees: [],
    assignee_options: [],
  };
}

function mockEventsQuery(startDate = "2099-05-01", endDate = "2099-05-30") {
  mocks.from.mockImplementation(() => ({
    select: () => ({
      eq: () => ({
        single: () =>
          Promise.resolve({
            data: { start_date: startDate, end_date: endDate },
            error: null,
          }),
      }),
    }),
  }));
}

const viewer = {
  id: USER_ID,
  role: "Admin" as const,
  committeeId: COMMITTEE_ID,
};

const committees = [{ id: COMMITTEE_ID, name: "Logistics" }];

describe("ActiveTaskDialog prerequisite lookup behavior", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    mocks.rpc.mockReset();
    mocks.from.mockReset();
    mockEventsQuery();
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("opens the Edit dialog and finishes a successful PATCH promptly even when the prerequisite lookup never resolves", async () => {
    const hangingPrereq = createDeferred<{ data: unknown; error: null }>();
    const onOpenChange = vi.fn();
    const onSettled = vi.fn().mockResolvedValue(undefined);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ success: true }),
    }) as typeof fetch;

    mocks.rpc.mockImplementation((name: string, args?: { p_task_id?: string }) => {
      if (name === "list_active_task_assignees_with_workload") {
        return Promise.resolve({ data: [], error: null });
      }
      if (name === "get_task_detail" && args?.p_task_id === TASK_A_ID) {
        return Promise.resolve({ data: [makeTaskDetail()], error: null });
      }
      if (name === "get_task_detail" && args?.p_task_id === PREREQ_1_ID) {
        return hangingPrereq.promise;
      }
      if (name === "get_task_edit_controls") {
        return Promise.resolve({
          data: [makeEditControls(PREREQ_1_ID)],
          error: null,
        });
      }
      if (name === "get_task_stored_priority") {
        return Promise.resolve({ data: "Medium", error: null });
      }
      throw new Error(`Unexpected RPC: ${name}`);
    });

    render(
      <ActiveTaskDialog
        open
        onOpenChange={onOpenChange}
        mode="edit"
        taskId={TASK_A_ID}
        viewer={viewer}
        committees={committees}
        onSettled={onSettled}
      />,
    );

    const titleInput = (await screen.findByLabelText("Task title")) as HTMLInputElement;
    expect(titleInput.value).toBe("Prepare stage");
    const saveButton = screen.getByRole("button", { name: "Save changes" });
    expect((saveButton as HTMLButtonElement).disabled).toBe(false);

    fireEvent.change(titleInput, { target: { value: "Prepare main stage" } });
    fireEvent.click(saveButton);

    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
    expect(saveButton.getAttribute("aria-busy")).toBe("false");
    expect((saveButton as HTMLButtonElement).disabled).toBe(false);
  });

  it("surfaces PATCH failures promptly and refreshes prerequisite schedule only when background reload shows a new dependency", async () => {
    let currentDependencyId: string | null = PREREQ_1_ID;
    const prereq2Deferred = createDeferred<{ data: unknown; error: null }>();
    const onOpenChange = vi.fn();
    const onSettled = vi.fn().mockResolvedValue(undefined);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      json: () => Promise.resolve({ error: "Save failed on server." }),
    }) as typeof fetch;

    mocks.rpc.mockImplementation((name: string, args?: { p_task_id?: string }) => {
      if (name === "list_active_task_assignees_with_workload") {
        return Promise.resolve({ data: [], error: null });
      }
      if (name === "get_task_detail" && args?.p_task_id === TASK_A_ID) {
        return Promise.resolve({ data: [makeTaskDetail()], error: null });
      }
      if (name === "get_task_detail" && args?.p_task_id === PREREQ_1_ID) {
        return Promise.resolve({
          data: [makeTaskDetail({ id: PREREQ_1_ID, due_date: "2099-05-12T00:00:00+00:00" })],
          error: null,
        });
      }
      if (name === "get_task_detail" && args?.p_task_id === PREREQ_2_ID) {
        return prereq2Deferred.promise;
      }
      if (name === "get_task_edit_controls") {
        return Promise.resolve({
          data: [makeEditControls(currentDependencyId)],
          error: null,
        });
      }
      if (name === "get_task_stored_priority") {
        return Promise.resolve({ data: "Medium", error: null });
      }
      throw new Error(`Unexpected RPC: ${name}`);
    });

    render(
      <ActiveTaskDialog
        open
        onOpenChange={onOpenChange}
        mode="edit"
        taskId={TASK_A_ID}
        viewer={viewer}
        committees={committees}
        onSettled={onSettled}
      />,
    );

    const titleInput = await screen.findByLabelText("Task title");
    const dueDateInput = screen.getByLabelText("Due date") as HTMLInputElement;

    // Wait for initial PREREQ_1 schedule (2099-05-12) to resolve, then change dueDate to confirm min.
    fireEvent.change(dueDateInput, { target: { value: "2099-05-13" } });
    await waitFor(() => {
      expect(dueDateInput.min).toBe("2099-05-12");
    });

    // Background reload returns unchanged dependency: keep PREREQ_1 schedule without re-fetching PREREQ_1.
    const prereq1CallsBefore = mocks.rpc.mock.calls.filter(
      ([name, args]) => name === "get_task_detail" && args?.p_task_id === PREREQ_1_ID,
    ).length;
    fireEvent.change(titleInput, { target: { value: "Updated stage" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    expect(await screen.findByText("Save failed on server.")).toBeTruthy();
    expect(dueDateInput.min).toBe("2099-05-12");
    const prereq1CallsAfter = mocks.rpc.mock.calls.filter(
      ([name, args]) => name === "get_task_detail" && args?.p_task_id === PREREQ_1_ID,
    ).length;
    expect(prereq1CallsAfter).toBe(prereq1CallsBefore);

    // Background reload now reports a DIFFERENT dependency (PREREQ_2) whose lookup hangs:
    // error must still surface immediately, old PREREQ_1 min clears immediately, and lookup starts for PREREQ_2.
    currentDependencyId = PREREQ_2_ID;
    fireEvent.change(titleInput, { target: { value: "Updated stage 2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => {
      expect(dueDateInput.min).toBe("2099-05-01");
    });
    expect(screen.getByText("Save failed on server.")).toBeTruthy();
    expect(
      mocks.rpc.mock.calls.some(
        ([name, args]) => name === "get_task_detail" && args?.p_task_id === PREREQ_2_ID,
      ),
    ).toBe(true);

    // Once PREREQ_2 resolves, its date applies.
    prereq2Deferred.resolve({
      data: [makeTaskDetail({ id: PREREQ_2_ID, due_date: "2099-05-20T00:00:00+00:00" })],
      error: null,
    });
    await waitFor(() => {
      expect(dueDateInput.min).toBe("2099-05-20");
    });
  });

  it("ignores stale prerequisite lookup results after switching to a different task or dependency", async () => {
    const staleTaskAPrereq = createDeferred<{ data: unknown; error: null }>();
    const onOpenChange = vi.fn();
    const onSettled = vi.fn().mockResolvedValue(undefined);

    mocks.rpc.mockImplementation((name: string, args?: { p_task_id?: string }) => {
      if (name === "list_active_task_assignees_with_workload") {
        return Promise.resolve({ data: [], error: null });
      }
      if (name === "get_task_detail" && args?.p_task_id === TASK_A_ID) {
        return Promise.resolve({
          data: [makeTaskDetail({ id: TASK_A_ID, title: "Task A", due_date: "2099-05-10T00:00:00+00:00" })],
          error: null,
        });
      }
      if (name === "get_task_detail" && args?.p_task_id === TASK_B_ID) {
        return Promise.resolve({
          data: [makeTaskDetail({ id: TASK_B_ID, title: "Task B", due_date: "2099-05-10T00:00:00+00:00" })],
          error: null,
        });
      }
      if (name === "get_task_detail" && args?.p_task_id === PREREQ_1_ID) {
        return staleTaskAPrereq.promise;
      }
      if (name === "get_task_detail" && args?.p_task_id === PREREQ_2_ID) {
        return Promise.resolve({
          data: [makeTaskDetail({ id: PREREQ_2_ID, due_date: "2099-05-14T00:00:00+00:00" })],
          error: null,
        });
      }
      if (name === "get_task_edit_controls" && args?.p_task_id === TASK_A_ID) {
        return Promise.resolve({ data: [makeEditControls(PREREQ_1_ID)], error: null });
      }
      if (name === "get_task_edit_controls" && args?.p_task_id === TASK_B_ID) {
        return Promise.resolve({ data: [makeEditControls(PREREQ_2_ID)], error: null });
      }
      if (name === "get_task_stored_priority") {
        return Promise.resolve({ data: "Medium", error: null });
      }
      throw new Error(`Unexpected RPC: ${name}`);
    });

    const { rerender } = render(
      <ActiveTaskDialog
        open
        onOpenChange={onOpenChange}
        mode="edit"
        taskId={TASK_A_ID}
        viewer={viewer}
        committees={committees}
        onSettled={onSettled}
      />,
    );

    expect(
      ((await screen.findByLabelText("Task title")) as HTMLInputElement).value,
    ).toBe("Task A");

    // Switch to Task B (which depends on PREREQ_2 = 2099-05-14) while Task A's PREREQ_1 lookup is still in flight.
    rerender(
      <ActiveTaskDialog
        open
        onOpenChange={onOpenChange}
        mode="edit"
        taskId={TASK_B_ID}
        viewer={viewer}
        committees={committees}
        onSettled={onSettled}
      />,
    );

    await waitFor(() => {
      expect(
        (screen.getByLabelText("Task title") as HTMLInputElement).value,
      ).toBe("Task B");
    });

    const dueDateInput = screen.getByLabelText("Due date") as HTMLInputElement;
    fireEvent.change(dueDateInput, { target: { value: "2099-05-15" } });
    await waitFor(() => {
      expect(dueDateInput.min).toBe("2099-05-14");
    });

    // Late resolution for Task A's PREREQ_1 (2099-05-25) must be ignored.
    await act(async () => {
      staleTaskAPrereq.resolve({
        data: [makeTaskDetail({ id: PREREQ_1_ID, due_date: "2099-05-25T00:00:00+00:00" })],
        error: null,
      });
      await staleTaskAPrereq.promise;
    });
    expect(dueDateInput.min).toBe("2099-05-14");
  });

  it("clears the previous prerequisite schedule immediately in Add mode when switching prerequisites", async () => {
    const slowPrereq2 = createDeferred<{ data: unknown; error: null }>();
    const onOpenChange = vi.fn();
    const onSettled = vi.fn().mockResolvedValue(undefined);
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ success: true }),
    }) as typeof fetch;

    mocks.rpc.mockImplementation((name: string, args?: { p_task_id?: string }) => {
      if (name === "list_active_task_assignees_with_workload") {
        return Promise.resolve({ data: [], error: null });
      }
      if (name === "get_task_detail" && args?.p_task_id === PREREQ_1_ID) {
        return Promise.resolve({
          data: [makeTaskDetail({ id: PREREQ_1_ID, due_date: "2099-05-20T00:00:00+00:00" })],
          error: null,
        });
      }
      if (name === "get_task_detail" && args?.p_task_id === PREREQ_2_ID) {
        return slowPrereq2.promise;
      }
      throw new Error(`Unexpected RPC: ${name}`);
    });

    render(
      <ActiveTaskDialog
        open
        onOpenChange={onOpenChange}
        mode="add"
        eventId={EVENT_ID}
        eventStartDate="2099-05-01"
        eventEndDate="2099-05-30"
        dependencyOptions={[
          { id: PREREQ_1_ID, label: "Prereq 1", status: "To Do" },
          { id: PREREQ_2_ID, label: "Prereq 2", status: "To Do" },
        ]}
        viewer={viewer}
        committees={committees}
        onSettled={onSettled}
      />,
    );

    const titleInput = await screen.findByLabelText("Task title");
    const dueDateInput = screen.getByLabelText("Due date") as HTMLInputElement;
    const committeeSelect = screen.getByLabelText("Committee");
    const dependencySelect = screen.getByLabelText("Depends on (optional)");

    fireEvent.change(titleInput, { target: { value: "Follow-up task" } });
    fireEvent.change(committeeSelect, { target: { value: COMMITTEE_ID } });
    fireEvent.change(dueDateInput, { target: { value: "2099-05-10" } });

    // Pick PREREQ_1 (2099-05-20): conflict appears immediately.
    fireEvent.change(dependencySelect, { target: { value: PREREQ_1_ID } });
    expect(
      await screen.findAllByText(
        "The due date cannot be before the prerequisite's due date (May 20, 2099).",
      ),
    ).toHaveLength(2);

    // Switch to PREREQ_2 while its lookup is still pending: old PREREQ_1 schedule clears immediately
    // and Save must not validate against PREREQ_1's date.
    fireEvent.change(dependencySelect, { target: { value: PREREQ_2_ID } });
    await waitFor(() => {
      expect(dueDateInput.min).toBe("2099-05-01");
    });

    fireEvent.click(screen.getByRole("button", { name: "Add task" }));
    await waitFor(() => {
      expect(globalThis.fetch).toHaveBeenCalledTimes(1);
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

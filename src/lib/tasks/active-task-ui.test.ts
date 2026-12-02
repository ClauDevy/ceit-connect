import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import type { BoardTask } from "../events/board";
import {
  editActiveTaskRpcArgs,
  validateCreateActiveTaskRequest,
  validateEditActiveTaskRequest,
} from "./active-task";
import {
  activeTaskPickerLimitMessage,
  buildActiveTaskSubmissionDraft,
  buildActiveTaskPickerCandidates,
  buildActiveTaskEditDraft,
  buildBulkPersonSelection,
  buildSinglePersonSelection,
  canShowBoardTaskEdit,
  canShowTaskPageEdit,
  formatTaskCalendarDate,
  formatTaskMetadataTimestamp,
  getActiveTaskDateInputMin,
  getActiveTaskDateInputMax,
  getActiveTaskBulkPresentation,
  getActiveTaskEventEndProblem,
  getCompletedTaskDetailReadOnlyInventory,
  getEffectiveTaskDateFloor,
  getTaskDateFloorProblem,
  getTaskPrerequisiteDateConflicts,
  getTaskPrerequisiteScheduleFromDetail,
  getTaskPrerequisiteScheduleFromDraft,
  nextActiveTaskPickerLimitAttempt,
  parseStoredTaskPriority,
  prepareActiveTaskEditSubmission,
  shouldApplyActiveTaskLoadResult,
} from "./active-task-ui";
import type { TaskDetail } from "./detail";
import type { TaskEditControlData } from "./edit-controls";

const eventBoardSource = [
  readFileSync("src/components/events/event-board.tsx", "utf8"),
  readFileSync("src/components/events/event-board-phase-controls.tsx", "utf8"),
].join("\n");
const eventBoardPageSource = readFileSync(
  "src/app/(dashboard)/events/[eventId]/page.tsx",
  "utf8",
);
const activeTaskDialogSource = readFileSync(
  "src/components/tasks/active-task-dialog.tsx",
  "utf8",
);

const committeeId = "30000000-0000-4000-8000-000000000001";
const otherCommitteeId = "30000000-0000-4000-8000-000000000002";

const task: TaskDetail = {
  id: "20000000-0000-4000-8000-000000000001",
  event_id: "10000000-0000-4000-8000-000000000001",
  event_name: "CEIT Week",
  event_status: "Active",
  title: "Prepare venue",
  description: "Confirm access.",
  phase: "Preparation",
  status: "To Do",
  effective_priority: "Critical",
  task_type: "Deliverable",
  due_date: "2026-10-30T00:00:00+00:00",
  call_time: null,
  end_time: null,
  created_at: "2026-10-28T11:00:00+00:00",
  updated_at: "2026-10-28T12:00:00.123456+00:00",
  committee_id: committeeId,
  committee_name: "Logistics",
  primary_assignees: [],
  assist_assignees: [],
  is_confidential: false,
  is_masked: false,
  has_dependency: false,
  is_blocked: false,
  dependency_label: null,
  access_list: [],
  phaseComplete: false,
};

const controls: TaskEditControlData = {
  can_set_dependency: true,
  can_set_confidentiality: true,
  can_edit_task: true,
  can_assign_people: true,
  can_delete: true,
  can_unassign_self: false,
  self_unassign_block_code: null,
  self_unassign_will_lose_access: false,
  depends_on_task_id: null,
  is_confidential: false,
  allowed_viewers: [],
  dependency_options: [],
  viewer_options: [],
  primary_assignees: [],
  assist_assignees: [],
  assignee_options: [],
};

const boardTask: BoardTask = {
  id: task.id,
  title: task.title,
  phase: task.phase,
  status: task.status,
  effective_priority: task.effective_priority,
  due_date: task.due_date,
  committee_id: committeeId,
  committee_name: task.committee_name,
  primary_assignees: [],
  assist_assignees: [],
  is_backlog: false,
  is_masked: false,
  phaseComplete: false,
  canReopen: false,
  reopenUpdatedAt: null,
};

describe("completed task detail inventory", () => {
  it("turns off every mutation surface while retaining a readable detail model", () => {
    expect(Object.values(getCompletedTaskDetailReadOnlyInventory(true))).toEqual(new Array(10).fill(false));
    expect(Object.values(getCompletedTaskDetailReadOnlyInventory(false))).toEqual(new Array(10).fill(true));
  });
});

describe("active task Edit prefill", () => {
  it("uses today's date as the input floor while preserving an unchanged old date", () => {
    expect(
      getActiveTaskDateInputMin({
        mode: "add",
        value: "",
        initialValue: null,
        today: "2026-11-14",
      }),
    ).toBe("2026-11-14");
    expect(
      getActiveTaskDateInputMin({
        mode: "edit",
        value: "2026-11-10",
        initialValue: "2026-11-10",
        today: "2026-11-14",
      }),
    ).toBe("2026-11-10");
    expect(
      getActiveTaskDateInputMin({
        mode: "edit",
        value: "2026-11-11",
        initialValue: "2026-11-10",
        today: "2026-11-14",
      }),
    ).toBe("2026-11-14");
  });

  it("keeps the duty-date relationship as the stricter End-date floor", () => {
    expect(
      getActiveTaskDateInputMin({
        mode: "edit",
        value: "2026-11-12",
        initialValue: "2026-11-12",
        today: "2026-11-14",
        relatedMin: "2026-11-11",
      }),
    ).toBe("2026-11-12");
    expect(
      getActiveTaskDateInputMin({
        mode: "add",
        value: "",
        initialValue: null,
        today: "2026-11-14",
        relatedMin: "2026-11-15",
      }),
    ).toBe("2026-11-15");
  });

  it("uses stored Low when calculated priority is Critical and preserves Low on a no-op save", () => {
    const draft = buildActiveTaskEditDraft(task, controls, "Low");
    expect(task.effective_priority).toBe("Critical");
    expect(draft?.priority).toBe("Low");
    expect(
      editActiveTaskRpcArgs({
        ...draft!,
        taskId: task.id,
        expectedUpdatedAt: task.updated_at!,
      }).p_priority,
    ).toBe("Low");
  });

  it("normalizes only redundant assignee viewers without rewriting a no-op edit", () => {
    const primaryId = "40000000-0000-4000-8000-000000000001";
    const assistId = "40000000-0000-4000-8000-000000000002";
    const inactiveViewerId = "40000000-0000-4000-8000-000000000003";
    const initial = buildActiveTaskEditDraft(
      task,
      {
        ...controls,
        is_confidential: true,
        primary_assignees: [{ id: primaryId, full_name: "Primary", avatar_url: null }],
        assist_assignees: [{ id: assistId, full_name: "Assist", avatar_url: null }],
        allowed_viewers: [
          { id: primaryId, full_name: "Primary", avatar_url: null },
          { id: assistId, full_name: "Assist", avatar_url: null },
          { id: inactiveViewerId, full_name: "Inactive viewer", avatar_url: null },
        ],
      },
      "Low",
    )!;
    expect(initial.allowedViewerIds).toEqual([inactiveViewerId]);

    const request = vi.fn();
    const redundantOnly = prepareActiveTaskEditSubmission(
      { ...initial, allowedViewerIds: [primaryId, assistId, inactiveViewerId] },
      initial,
      [assistId],
    );
    if (redundantOnly) request(redundantOnly);
    expect(redundantOnly).toBeNull();
    expect(request).not.toHaveBeenCalled();

    const realChange = prepareActiveTaskEditSubmission(
      {
        ...initial,
        title: "Changed title",
        allowedViewerIds: [primaryId, assistId, inactiveViewerId],
      },
      initial,
      [assistId],
    );
    if (realChange) request(realChange);
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({ allowedViewerIds: [inactiveViewerId] }),
    );
  });

  it.each([
    [
      "an early-morning Manila end",
      "2026-11-01T15:00:00.000Z",
      "2026-11-01T18:30:00.000Z",
      "2026-11-01",
      "2026-11-02",
      "02:30",
    ],
    [
      "a Dec 31 to Jan 1 overnight",
      "2026-12-31T15:00:00.000Z",
      "2026-12-31T18:00:00.000Z",
      "2026-12-31",
      "2027-01-01",
      "02:00",
    ],
  ])("restores %s from stored timestamps in Asia/Manila", (_, callTime, endTime, dutyDate, endDate, clock) => {
    const initial = buildActiveTaskEditDraft(
      { ...task, task_type: "LiveOperation", call_time: callTime, end_time: endTime },
      controls,
      "Low",
    )!;
    expect(initial).toMatchObject({ dutyDate, callTime: "23:00", endDate, endTime: clock });
    expect(prepareActiveTaskEditSubmission(initial, initial, [])).toBeNull();
    expect(
      editActiveTaskRpcArgs({ ...initial, taskId: task.id, expectedUpdatedAt: task.updated_at! }),
    ).toMatchObject({ p_call_time: callTime, p_end_time: endTime });

    const unrelatedEdit = prepareActiveTaskEditSubmission(
      { ...initial, title: "Changed title" },
      initial,
      [],
    )!;
    const request = validateEditActiveTaskRequest({
      ...unrelatedEdit,
      taskId: task.id,
      expectedUpdatedAt: task.updated_at!,
    });
    expect(request.ok).toBe(true);
    if (request.ok) {
      expect(editActiveTaskRpcArgs(request.data)).toMatchObject({
        p_call_time: callTime,
        p_end_time: endTime,
      });
    }
  });

  it("keeps same-day End date blank so moving Duty date moves the whole schedule", () => {
    const initial = buildActiveTaskEditDraft(
      {
        ...task,
        task_type: "LiveOperation",
        call_time: "2026-11-01T01:00:00.000Z",
        end_time: "2026-11-01T03:00:00.000Z",
      },
      controls,
      "Low",
    )!;
    expect(initial).toMatchObject({
      dutyDate: "2026-11-01",
      callTime: "09:00",
      endDate: "",
      endTime: "11:00",
    });
    const edited = prepareActiveTaskEditSubmission(
      { ...initial, dutyDate: "2026-11-02" },
      initial,
      [],
    )!;
    const request = validateEditActiveTaskRequest({
      ...edited,
      taskId: task.id,
      expectedUpdatedAt: task.updated_at!,
    });
    expect(request.ok).toBe(true);
    if (request.ok) {
      expect(editActiveTaskRpcArgs(request.data)).toMatchObject({
        p_call_time: "2026-11-02T01:00:00.000Z",
        p_end_time: "2026-11-02T03:00:00.000Z",
      });
    }
  });

  it('keeps a same-day no-op edit on the "No changes to save." path', () => {
    const initial = buildActiveTaskEditDraft(
      {
        ...task,
        task_type: "LiveOperation",
        call_time: "2026-11-01T01:00:00.000Z",
        end_time: "2026-11-01T03:00:00.000Z",
      },
      controls,
      "Low",
    )!;
    expect(initial.endDate).toBe("");
    expect(prepareActiveTaskEditSubmission(initial, initial, [])).toBeNull();
    expect(activeTaskDialogSource).toMatch(
      /if \(!preparedDraft\) \{\s+setError\("No changes to save\."\);/,
    );
  });

  it("never applies an Edit background load over typed values or its token", () => {
    expect(shouldApplyActiveTaskLoadResult("edit", true)).toBe(false);
    expect(shouldApplyActiveTaskLoadResult("edit", false)).toBe(true);
    expect(shouldApplyActiveTaskLoadResult("add", true)).toBe(true);
  });

  it("submits a title-only edit for a grandfathered out-of-range schedule", () => {
    const initial = buildActiveTaskEditDraft(task, controls, "Low")!;
    initial.dueDate = "2026-11-12";
    initial.dutyDate = "2026-11-13";
    initial.endDate = "2026-11-14";
    const edited = { ...initial, title: "Changed title" };
    const prepared = prepareActiveTaskEditSubmission(edited, initial, []);
    const submit = vi.fn();

    expect(
      getActiveTaskDateInputMax({
        mode: "edit",
        value: initial.dueDate,
        initialValue: initial.dueDate,
        eventEndDate: "2026-11-06",
      }),
    ).toBeUndefined();
    expect(
      getActiveTaskDateInputMax({
        mode: "edit",
        value: initial.endDate,
        initialValue: initial.endDate,
        eventEndDate: "2026-11-06",
      }),
    ).toBeUndefined();
    expect(
      getActiveTaskDateInputMax({
        mode: "edit",
        value: initial.dutyDate,
        initialValue: initial.dutyDate,
        eventEndDate: "2026-11-06",
      }),
    ).toBeUndefined();
    expect(
      getActiveTaskEventEndProblem({
        mode: "edit",
        draft: prepared!,
        initialDraft: initial,
        eventEndDate: "2026-11-06",
      }),
    ).toBeNull();
    if (prepared) submit(prepared);
    expect(submit).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "Changed title",
        dueDate: "2026-11-12",
        dutyDate: "",
        endDate: "",
      }),
    );
  });

  it("keeps an edited Deliverable due date in form state but submits the stored date after switching to Live Operation", () => {
    const initial = buildActiveTaskEditDraft(task, controls, "Low")!;
    const edited = {
      ...initial,
      dueDate: "2026-11-20",
      taskType: "LiveOperation" as const,
      dutyDate: "2026-11-21",
      callTime: "09:00",
    };

    const submitted = buildActiveTaskSubmissionDraft({
      mode: "edit",
      draft: edited,
      initialDraft: initial,
      assistAssigneeIds: [],
    });

    expect(edited.dueDate).toBe("2026-11-20");
    expect(submitted.dueDate).toBe("2026-10-30");
    expect(validateEditActiveTaskRequest({
      taskId: task.id,
      expectedUpdatedAt: task.updated_at,
      ...submitted,
    }).ok).toBe(true);
  });

  it("keeps both schedule sets while switching and sends only the final type's values", () => {
    const typed = {
      ...buildActiveTaskEditDraft(task, controls, "Low")!,
      dueDate: "2026-11-20",
      dutyDate: "2026-11-21",
      callTime: "09:00",
      endDate: "2026-11-22",
      endTime: "10:00",
    };
    const liveState = { ...typed, taskType: "LiveOperation" as const };
    const deliverableState = { ...liveState, taskType: "Deliverable" as const };

    expect(deliverableState).toMatchObject({
      dueDate: "2026-11-20",
      dutyDate: "2026-11-21",
      callTime: "09:00",
      endDate: "2026-11-22",
      endTime: "10:00",
    });
    expect(buildActiveTaskSubmissionDraft({
      mode: "edit",
      draft: liveState,
      initialDraft: typed,
      assistAssigneeIds: [],
    })).toMatchObject({ dueDate: "2026-11-20", dutyDate: "2026-11-21" });
    expect(buildActiveTaskSubmissionDraft({
      mode: "edit",
      draft: deliverableState,
      initialDraft: typed,
      assistAssigneeIds: [],
    })).toMatchObject({
      dueDate: "2026-11-20",
      dutyDate: "",
      callTime: "",
      endDate: "",
      endTime: "",
    });
  });

  it("submits no due date for a new Live Operation and keeps the strict request shape valid", () => {
    const liveDraft = buildActiveTaskSubmissionDraft({
      mode: "add",
      draft: {
        ...buildActiveTaskEditDraft(task, controls, "Low")!,
        taskType: "LiveOperation",
        dueDate: "2000-01-01",
        dutyDate: "2026-11-21",
        callTime: "09:00",
      },
      initialDraft: null,
      assistAssigneeIds: [],
    });

    expect(liveDraft.dueDate).toBe("");
    expect(validateCreateActiveTaskRequest({ eventId: task.event_id, ...liveDraft }).ok).toBe(true);
  });

  it("wires type toggles without destructive field clearing and uses shared wording", () => {
    expect(activeTaskDialogSource).toContain("onClick={() => updateDraft({ taskType: type })}");
    expect(activeTaskDialogSource).not.toContain("Philippine duty date");
    expect(activeTaskDialogSource).toContain("Set the task details, schedule, and assignees.");
    expect(activeTaskDialogSource).toContain("A Live Operation schedule is optional.");
  });

  it.each([
    ["duty date", { dutyDate: "2026-11-15" }, "dutyDate", "The duty date cannot be after the event end date (Nov 6, 2026)."],
    ["end date", { endDate: "2026-11-15" }, "endDate", "The end date cannot be after the event end date (Nov 6, 2026)."],
  ])("rejects a changed grandfathered %s on its exact field", (_, change, field, message) => {
    const initial = buildActiveTaskEditDraft(
      {
        ...task,
        task_type: "LiveOperation",
        call_time: "2026-11-12T15:00:00.000Z",
        end_time: "2026-11-12T18:00:00.000Z",
      },
      controls,
      "Low",
    )!;
    initial.dueDate = "2026-11-12";
    expect(
      getActiveTaskEventEndProblem({
        mode: "edit",
        draft: { ...initial, ...change },
        initialDraft: initial,
        eventEndDate: "2026-11-06",
      }),
    ).toEqual({ field, message });
  });

  it("rejects an End-time-only edit when a blank same-day End date is after the event", () => {
    const initial = buildActiveTaskEditDraft(
      {
        ...task,
        task_type: "LiveOperation",
        call_time: "2026-11-12T01:00:00.000Z",
        end_time: "2026-11-12T03:00:00.000Z",
      },
      controls,
      "Low",
    )!;
    expect(initial).toMatchObject({ dutyDate: "2026-11-12", endDate: "", endTime: "11:00" });
    expect(
      getActiveTaskEventEndProblem({
        mode: "edit",
        draft: { ...initial, endTime: "11:30" },
        initialDraft: initial,
        eventEndDate: "2026-11-06",
      }),
    ).toEqual({
      field: "endDate",
      message: "The end date cannot be after the event end date (Nov 6, 2026).",
    });
  });

  it("allows an unrelated edit of the same grandfathered blank-End-date task", () => {
    const initial = buildActiveTaskEditDraft(
      {
        ...task,
        task_type: "LiveOperation",
        call_time: "2026-11-12T01:00:00.000Z",
        end_time: "2026-11-12T03:00:00.000Z",
      },
      controls,
      "Low",
    )!;
    expect(
      getActiveTaskEventEndProblem({
        mode: "edit",
        draft: { ...initial, title: "Changed title" },
        initialDraft: initial,
        eventEndDate: "2026-11-06",
      }),
    ).toBeNull();
  });

  it("allows an End-time edit when the effective same-day End date is inside the event", () => {
    const initial = buildActiveTaskEditDraft(
      {
        ...task,
        task_type: "LiveOperation",
        call_time: "2026-11-05T01:00:00.000Z",
        end_time: "2026-11-05T03:00:00.000Z",
      },
      controls,
      "Low",
    )!;
    expect(initial.endDate).toBe("");
    expect(
      getActiveTaskEventEndProblem({
        mode: "edit",
        draft: { ...initial, endTime: "11:30" },
        initialDraft: initial,
        eventEndDate: "2026-11-06",
      }),
    ).toBeNull();
  });

  it("keeps explicit overnight End-date event-bound behavior", () => {
    const initial = buildActiveTaskEditDraft(
      {
        ...task,
        task_type: "LiveOperation",
        call_time: "2026-11-05T15:00:00.000Z",
        end_time: "2026-11-05T18:00:00.000Z",
      },
      controls,
      "Low",
    )!;
    expect(initial).toMatchObject({ dutyDate: "2026-11-05", endDate: "2026-11-06" });
    expect(
      getActiveTaskEventEndProblem({
        mode: "edit",
        draft: { ...initial, endTime: "02:30" },
        initialDraft: initial,
        eventEndDate: "2026-11-05",
      }),
    ).toEqual({
      field: "endDate",
      message: "The end date cannot be after the event end date (Nov 5, 2026).",
    });
  });

  it("accepts only a valid stored priority and treats null as unavailable", () => {
    expect(parseStoredTaskPriority("High")).toBe("High");
    expect(parseStoredTaskPriority(null)).toBeNull();
    expect(parseStoredTaskPriority("Urgent")).toBeUndefined();
  });
});

describe("active task stored-state picker candidates", () => {
  const person = (id: string) => ({ id });
  const actor = person("actor");
  const storedViewer = person("stored-viewer");
  const storedAssignee = person("stored-assignee");
  const newcomer = person("new-person");
  const all = [actor, storedViewer, storedAssignee, newcomer];

  it("adds a new actor only to assignee candidates", () => {
    const result = buildActiveTaskPickerCandidates(all, [], [], [], actor.id);
    expect(result.assignees).toContain(actor);
    expect(result.viewers).not.toContain(actor);
  });

  it("keeps an actor stored only as a viewer available only to the viewer picker", () => {
    const result = buildActiveTaskPickerCandidates(all, [], [], [actor], actor.id);
    expect(result.assignees).not.toContain(actor);
    expect(result.viewers).toContain(actor);
  });

  it("keeps an actor stored as an assignee available only to the assignee picker", () => {
    const result = buildActiveTaskPickerCandidates(all, [actor], [], [], actor.id);
    expect(result.assignees).toContain(actor);
    expect(result.viewers).not.toContain(actor);
  });

  it("keeps a stored viewer out of new assignee options", () => {
    const result = buildActiveTaskPickerCandidates(all, [], [], [storedViewer], actor.id);
    expect(result.assignees).not.toContain(storedViewer);
    expect(result.viewers).toContain(storedViewer);
  });

  it("keeps a stored assignee out of new viewer options", () => {
    const result = buildActiveTaskPickerCandidates(all, [storedAssignee], [], [], actor.id);
    expect(result.assignees).toContain(storedAssignee);
    expect(result.viewers).not.toContain(storedAssignee);
  });

  it("keeps a new non-actor person available to both pickers", () => {
    const result = buildActiveTaskPickerCandidates(all, [], [], [], actor.id);
    expect(result.assignees).toContain(newcomer);
    expect(result.viewers).toContain(newcomer);
  });

  it("allows a stored viewer to be removed and re-added from stored DB state", () => {
    const first = buildActiveTaskPickerCandidates(all, [], [], [storedViewer], actor.id);
    const afterUnsavedRemoval = buildActiveTaskPickerCandidates(
      all,
      [],
      [],
      [storedViewer],
      actor.id,
    );
    expect(first.viewers).toContain(storedViewer);
    expect(afterUnsavedRemoval.viewers).toContain(storedViewer);
  });
});

describe("active task edit visibility", () => {
  it("shows board Add Task only on an Active board for an active Admin or Co-Admin profile", () => {
    expect(eventBoardSource).toContain(
      'const canAddTask = viewer.role === "Admin" || viewer.role === "Co-Admin"',
    );
    expect(eventBoardPageSource).toMatch(
      /getActiveProfileForRoles\(\[\s*"Admin",\s*"Co-Admin",\s*"Member",\s*\]\)/,
    );
    expect(eventBoardPageSource).toContain(
      'if (!profile) redirect("/home")',
    );
    expect(eventBoardPageSource).toContain('.eq("status", "Active")');
  });

  it("shows board Edit to Admin and the owning Co-Admin only", () => {
    expect(canShowBoardTaskEdit({ role: "Admin", committeeId: null }, boardTask)).toBe(true);
    expect(canShowBoardTaskEdit({ role: "Co-Admin", committeeId }, boardTask)).toBe(true);
    expect(canShowBoardTaskEdit({ role: "Co-Admin", committeeId: otherCommitteeId }, boardTask)).toBe(false);
    expect(canShowBoardTaskEdit({ role: "Member", committeeId }, boardTask)).toBe(false);
    expect(canShowBoardTaskEdit({ role: "Admin", committeeId: null }, { ...boardTask, is_masked: true })).toBe(false);
  });

  it("hides task-page Edit for masked, Draft, Archived, or denied tasks", () => {
    expect(canShowTaskPageEdit(task, controls)).toBe(true);
    expect(canShowTaskPageEdit({ ...task, is_masked: true }, controls)).toBe(false);
    expect(canShowTaskPageEdit({ ...task, event_status: "Draft" }, controls)).toBe(false);
    expect(canShowTaskPageEdit({ ...task, event_status: "Archived" }, controls)).toBe(false);
    expect(canShowTaskPageEdit(task, { ...controls, can_edit_task: false })).toBe(false);
  });
});

describe("active task committee bulk selection", () => {
  it("hides zero-member controls and shows Clear only for selected visible members", () => {
    expect(getActiveTaskBulkPresentation("CARA", 0, 0, 0)).toEqual({
      showControls: false,
      showClear: false,
      emptyMessage: "No active CARA members",
    });
    expect(getActiveTaskBulkPresentation("CARA", 2, 0, 0)).toEqual({
      showControls: false,
      showClear: false,
      emptyMessage: "No CARA members match this search",
    });
    expect(getActiveTaskBulkPresentation("CARA", 2, 2, 0)).toEqual({
      showControls: true,
      showClear: false,
      emptyMessage: null,
    });
    expect(getActiveTaskBulkPresentation("CARA", 2, 2, 1)).toEqual({
      showControls: true,
      showClear: true,
      emptyMessage: null,
    });
  });

  it("treats zero committee matches with three outside selections as a no-op without a cap error", () => {
    const selectedIds = ["cia", "coexa", "dis"];
    const attempt = buildBulkPersonSelection(selectedIds, [], true, 100);
    expect(attempt).toEqual({
      ids: selectedIds,
      attemptedCount: 3,
      exceedsLimit: false,
    });
    expect(
      nextActiveTaskPickerLimitAttempt({
        type: "overflow",
        kind: "primary",
        attemptedCount: attempt.attemptedCount,
      }),
    ).toBeNull();
  });

  it("adds only matching bulk ids below the cap and preserves previously selected outsiders", () => {
    const attempt = buildBulkPersonSelection(
      ["selected-outside"],
      ["cara-1", "cara-2"],
      true,
      100,
    );
    expect(attempt).toEqual({
      ids: ["selected-outside", "cara-1", "cara-2"],
      attemptedCount: 3,
      exceedsLimit: false,
    });
    expect(attempt.ids).not.toContain("unselected-outside");
  });

  it("allows exactly 100 and applies nothing for assignee 101 or viewer 51", () => {
    const first99 = Array.from({ length: 99 }, (_, index) => `primary-${index}`);
    const exactly100 = buildBulkPersonSelection(first99, ["primary-99"], true, 100);
    expect(exactly100).toMatchObject({ attemptedCount: 100, exceedsLimit: false });

    const primaryIds = Array.from({ length: 100 }, (_, index) => `primary-${index}`);
    const primaryOverflow = buildSinglePersonSelection(
      primaryIds,
      "primary-101",
      true,
      100,
    );
    expect(primaryOverflow).toMatchObject({ attemptedCount: 101, exceedsLimit: true });
    const appliedPrimaryIds = primaryOverflow.exceedsLimit
      ? primaryIds
      : primaryOverflow.ids;
    expect(appliedPrimaryIds).toBe(primaryIds);
    expect(buildSinglePersonSelection(primaryIds, "primary-0", false, 100)).toMatchObject({
      attemptedCount: 99,
      exceedsLimit: false,
    });

    const viewerIds = Array.from({ length: 50 }, (_, index) => `viewer-${index}`);
    const viewerOverflow = buildSinglePersonSelection(
      viewerIds,
      "viewer-51",
      true,
      50,
    );
    expect(viewerOverflow).toMatchObject({ attemptedCount: 51, exceedsLimit: true });
    const appliedViewerIds = viewerOverflow.exceedsLimit
      ? viewerIds
      : viewerOverflow.ids;
    expect(appliedViewerIds).toBe(viewerIds);
    expect(buildSinglePersonSelection(viewerIds, "viewer-0", false, 50)).toMatchObject({
      attemptedCount: 49,
      exceedsLimit: false,
    });
  });

  it("derives cap text from the real attempted count and clears only picker-limit state", () => {
    const overflow = nextActiveTaskPickerLimitAttempt({
      type: "overflow",
      kind: "primary",
      attemptedCount: 101,
    });
    expect(activeTaskPickerLimitMessage(overflow)).toBe("Select up to 100 people.");
    expect(activeTaskPickerLimitMessage(nextActiveTaskPickerLimitAttempt({ type: "clear" }))).toBeNull();
    expect(
      activeTaskPickerLimitMessage(
        nextActiveTaskPickerLimitAttempt({
          type: "overflow",
          kind: "viewer",
          attemptedCount: 50,
        }),
      ),
    ).toBeNull();
  });

  it("clears a displayed assignee-cap message after removing one of ten selected people", () => {
    const selectedIds = Array.from({ length: 10 }, (_, index) =>
      index === 0
        ? "01900000-0000-7000-8000-000000000001"
        : `40000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    );
    const validation = validateCreateActiveTaskRequest({
      eventId: "10000000-0000-4000-8000-000000000001",
      title: "Prepare venue",
      description: "",
      phase: "Preparation",
      committeeId,
      priority: "Medium",
      taskType: "Deliverable",
      dueDate: "",
      dutyDate: "",
      callTime: "",
      endTime: "",
      primaryAssigneeIds: selectedIds,
      isConfidential: false,
      allowedViewerIds: [],
    });
    expect(validation).toMatchObject({ ok: true });

    const removal = buildSinglePersonSelection(
      selectedIds,
      selectedIds[1],
      false,
      100,
    );
    expect(removal).toMatchObject({ attemptedCount: 9, exceedsLimit: false });
    const pickerLimitAfterRemoval = nextActiveTaskPickerLimitAttempt({
      type: "clear",
    });
    const displayedMessages = [
      validation.ok ? null : validation.message,
      activeTaskPickerLimitMessage(pickerLimitAfterRemoval),
    ].filter(Boolean);

    expect(displayedMessages).not.toContain("Select up to 100 people.");
  });
});

describe("task metadata time", () => {
  it("formats absolute timestamps in Asia/Manila", () => {
    expect(
      formatTaskMetadataTimestamp("2026-10-28T12:00:00+00:00").replace(
        /\u202f/g,
        " ",
      ),
    ).toBe("Oct 28, 2026, 8:00 PM");
  });
});

describe("shared task date floors and prerequisite bounds", () => {
  const baseSchedule = {
    taskType: "Deliverable" as const,
    dueDate: "",
    dutyDate: "",
    callTime: "",
    endDate: "",
    endTime: "",
  };

  it("applies the later of today and event start date on the board, but omits the today floor in Create/Edit Event", () => {
    expect(
      getEffectiveTaskDateFloor({
        today: "2026-12-03",
        eventStartDate: "2026-12-10",
      }),
    ).toEqual({ kind: "eventStart", date: "2026-12-10" });

    expect(
      getEffectiveTaskDateFloor({
        today: "2026-12-03",
        eventStartDate: "2026-11-15",
      }),
    ).toEqual({ kind: "today", date: "2026-12-03" });

    // Create/Edit Event omits `today`, so past-dated events still allow past-dated tasks on/after event start.
    expect(
      getActiveTaskDateInputMin({
        mode: "add",
        value: "",
        initialValue: null,
        today: null,
        eventStartDate: "2026-11-15",
      }),
    ).toBe("2026-11-15");
    expect(
      getTaskDateFloorProblem({
        mode: "add",
        draft: { ...baseSchedule, dueDate: "2026-11-20" },
        initialDraft: null,
        today: null,
        eventStartDate: "2026-11-15",
      }),
    ).toBeNull();
    expect(
      getTaskDateFloorProblem({
        mode: "add",
        draft: { ...baseSchedule, dueDate: "2026-11-10" },
        initialDraft: null,
        today: null,
        eventStartDate: "2026-11-15",
      }),
    ).toEqual({
      field: "dueDate",
      message: "The due date cannot be before the event start date (Nov 15, 2026).",
    });

    // On the board dialog, today is supplied so a past date is rejected even when the event started earlier.
    expect(
      getTaskDateFloorProblem({
        mode: "add",
        draft: { ...baseSchedule, dueDate: "2026-11-20" },
        initialDraft: null,
        today: "2026-12-03",
        eventStartDate: "2026-11-15",
      }),
    ).toEqual({
      field: "dueDate",
      message: "Choose today or a later due date.",
    });

    // Blank event start date on Create Event with no prerequisite has no lower-bound floor.
    expect(
      getActiveTaskDateInputMin({
        mode: "add",
        value: "",
        initialValue: null,
        today: null,
        eventStartDate: null,
      }),
    ).toBeUndefined();
  });

  it("extracts Due date for Deliverable prerequisites, Duty date for Live Operations, and ignores missing or masked prerequisites", () => {
    expect(
      getTaskPrerequisiteScheduleFromDetail({
        is_masked: false,
        task_type: "Deliverable",
        due_date: "2026-12-10T00:00:00+00:00",
        call_time: null,
      }),
    ).toEqual({ date: "2026-12-10", kind: "due" });

    // Live Operation uses its Duty date (call_time in PH time) and ignores any legacy stored due_date.
    expect(
      getTaskPrerequisiteScheduleFromDetail({
        is_masked: false,
        task_type: "LiveOperation",
        due_date: "2026-12-20T00:00:00+00:00",
        call_time: "2026-12-09T17:00:00.000Z", // Dec 10, 2026 01:00 AM PH
      }),
    ).toEqual({ date: "2026-12-10", kind: "duty" });

    expect(
      getTaskPrerequisiteScheduleFromDetail({
        is_masked: false,
        task_type: "LiveOperation",
        due_date: "2026-12-20T00:00:00+00:00",
        call_time: null,
      }),
    ).toBeNull();

    expect(
      getTaskPrerequisiteScheduleFromDetail({
        is_masked: true,
        task_type: "Deliverable",
        due_date: "2026-12-10T00:00:00+00:00",
        call_time: null,
      }),
    ).toBeNull();

    expect(
      getTaskPrerequisiteScheduleFromDraft({
        taskType: "LiveOperation",
        dueDate: "2026-12-20",
        callDate: "2026-12-12",
      }),
    ).toEqual({ date: "2026-12-12", kind: "duty" });
    expect(
      getTaskPrerequisiteScheduleFromDraft({
        taskType: "Deliverable",
        dueDate: "",
        callDate: "",
      }),
    ).toBeNull();
  });

  it("blocks dates earlier than the prerequisite, allows same-day, and warns immediately without mutating the entered date", () => {
    const deliverablePrereq = { date: "2026-12-10", kind: "due" as const };
    const liveOpPrereq = { date: "2026-12-10", kind: "duty" as const };

    // Same day is allowed.
    expect(
      getTaskDateFloorProblem({
        mode: "add",
        draft: { ...baseSchedule, dueDate: "2026-12-10" },
        initialDraft: null,
        today: "2026-12-03",
        eventStartDate: "2026-12-01",
        prerequisite: deliverablePrereq,
      }),
    ).toBeNull();

    // Earlier date is blocked with readable date and no timezone wording.
    const earlier = getTaskDateFloorProblem({
      mode: "add",
      draft: { ...baseSchedule, dueDate: "2026-12-09" },
      initialDraft: null,
      today: "2026-12-03",
      eventStartDate: "2026-12-01",
      prerequisite: liveOpPrereq,
    });
    expect(earlier).toEqual({
      field: "dueDate",
      message: "The due date cannot be before the prerequisite's duty date (Dec 10, 2026).",
    });
    expect(earlier?.message).not.toMatch(/manila|utc|gmt|pht|timezone|time zone/i);

    // Immediate conflict helper warns without modifying the draft.
    const draftBefore = { ...baseSchedule, dueDate: "2026-12-08" };
    const conflicts = getTaskPrerequisiteDateConflicts({
      draft: draftBefore,
      prerequisite: deliverablePrereq,
      active: true,
    });
    expect(conflicts).toEqual({
      dueDate: "The due date cannot be before the prerequisite's due date (Dec 10, 2026).",
    });
    expect(draftBefore.dueDate).toBe("2026-12-08");
  });

  it("grandfathers unchanged dates on edit until the date or prerequisite changes", () => {
    const initial = {
      ...baseSchedule,
      dueDate: "2026-12-05",
    };
    const prerequisite = { date: "2026-12-10", kind: "due" as const };

    // Unrelated edit stays allowed.
    expect(
      getTaskDateFloorProblem({
        mode: "edit",
        draft: initial,
        initialDraft: initial,
        today: "2026-12-08",
        eventStartDate: "2026-12-09",
        prerequisite,
        prerequisiteChanged: false,
      }),
    ).toBeNull();

    // Changing the prerequisite triggers a conflict without requiring the date field to be touched first.
    expect(
      getTaskDateFloorProblem({
        mode: "edit",
        draft: initial,
        initialDraft: initial,
        today: null,
        eventStartDate: "2026-12-01",
        prerequisite,
        prerequisiteChanged: true,
      }),
    ).toEqual({
      field: "dueDate",
      message: "The due date cannot be before the prerequisite's due date (Dec 10, 2026).",
    });
  });

  it("matches Save grandfathering in getActiveTaskDateInputMin for unchanged dates below event start or today", () => {
    // Unchanged saved date below event start without a replacement prerequisite stays grandfathered.
    expect(
      getActiveTaskDateInputMin({
        mode: "edit",
        value: "2026-12-05",
        initialValue: "2026-12-05",
        today: "2026-12-08",
        eventStartDate: "2026-12-10",
        prerequisiteDate: null,
        prerequisiteChanged: false,
      }),
    ).toBe("2026-12-05");

    // Replacement prerequisite without a date or on/before the saved date keeps grandfathering (matches Save).
    expect(
      getActiveTaskDateInputMin({
        mode: "edit",
        value: "2026-12-05",
        initialValue: "2026-12-05",
        today: null,
        eventStartDate: "2026-12-10",
        prerequisiteDate: null,
        prerequisiteChanged: true,
      }),
    ).toBe("2026-12-05");
    expect(
      getActiveTaskDateInputMin({
        mode: "edit",
        value: "2026-12-05",
        initialValue: "2026-12-05",
        today: null,
        eventStartDate: "2026-12-10",
        prerequisiteDate: "2026-12-05",
        prerequisiteChanged: true,
      }),
    ).toBe("2026-12-05");
    expect(
      getTaskDateFloorProblem({
        mode: "edit",
        draft: { ...baseSchedule, dueDate: "2026-12-05" },
        initialDraft: { ...baseSchedule, dueDate: "2026-12-05" },
        today: null,
        eventStartDate: "2026-12-10",
        prerequisite: { date: "2026-12-05", kind: "due" },
        prerequisiteChanged: true,
      }),
    ).toBeNull();

    // Replacement prerequisite later than the saved date removes the exemption (matches Save).
    expect(
      getActiveTaskDateInputMin({
        mode: "edit",
        value: "2026-12-05",
        initialValue: "2026-12-05",
        today: null,
        eventStartDate: "2026-12-10",
        prerequisiteDate: "2026-12-08",
        prerequisiteChanged: true,
      }),
    ).toBe("2026-12-10");
    expect(
      getActiveTaskDateInputMin({
        mode: "edit",
        value: "2026-12-05",
        initialValue: "2026-12-05",
        today: null,
        eventStartDate: "2026-12-10",
        prerequisiteDate: "2026-12-15",
        prerequisiteChanged: true,
      }),
    ).toBe("2026-12-15");

    // Any changed date enforces the full floor regardless of prerequisiteChanged.
    expect(
      getActiveTaskDateInputMin({
        mode: "edit",
        value: "2026-12-06",
        initialValue: "2026-12-05",
        today: null,
        eventStartDate: "2026-12-10",
        prerequisiteDate: "2026-12-04",
        prerequisiteChanged: false,
      }),
    ).toBe("2026-12-10");
  });

  it("formats calendar dates in readable form and keeps board prerequisite lookup non-blocking", () => {
    expect(formatTaskCalendarDate("2026-12-10")).toBe("Dec 10, 2026");

    const eventFormSource = readFileSync("src/components/events/event-form.tsx", "utf8");
    const eventFormDialogSource = readFileSync("src/components/events/event-form-task-dialog.tsx", "utf8");
    const boardDialogsSource = readFileSync("src/components/events/event-board-dialogs.tsx", "utf8");

    expect(boardDialogsSource).toContain("eventStartDate={event.start_date}");
    expect(activeTaskDialogSource).toContain("today: getAppCalendarDate()");
    expect(activeTaskDialogSource).toContain("eventStartDate: resolvedEventStartDate");
    expect(activeTaskDialogSource).toContain("disabled={!ready || busy}");
    expect(activeTaskDialogSource).toContain("Could not check the prerequisite's date right now.");
    expect(eventFormSource).toContain("today: null");
    expect(eventFormDialogSource).toContain("today: null");
    expect(eventFormSource).toContain("cannot be after the event end date (${formatTaskCalendarDate(endDate)}).");
  });
});

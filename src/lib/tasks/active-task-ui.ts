import { formatDateSafe } from "../safe-date";
import type { BoardTask } from "../events/board";
import { splitAppTimestamp, APP_TIME_ZONE } from "../timezone";
import {
  ACTIVE_TASK_PRIORITIES,
  type ActiveTaskDraft,
  type ActiveTaskPriority,
} from "./active-task";
import type { TaskDetail } from "./detail";
import type { TaskEditControlData } from "./edit-controls";

export type ActiveTaskViewer = {
  id?: string;
  role: "Admin" | "Co-Admin" | "Member";
  committeeId: string | null;
};

export function buildActiveTaskPickerCandidates<T extends { id: string }>(
  candidates: readonly T[],
  storedPrimaryAssignees: readonly { id: string }[],
  storedAssistAssignees: readonly { id: string }[],
  storedAllowedViewers: readonly { id: string }[],
  actorId: string,
) {
  const storedAssigneeIds = new Set(
    [...storedPrimaryAssignees, ...storedAssistAssignees].map(
      (person) => person.id,
    ),
  );
  const storedViewerIds = new Set(
    storedAllowedViewers.map((person) => person.id),
  );
  return {
    assignees: candidates.filter(
      (person) =>
        storedAssigneeIds.has(person.id) ||
        !storedViewerIds.has(person.id),
    ),
    viewers: candidates.filter(
      (person) =>
        storedViewerIds.has(person.id) ||
        (person.id !== actorId && !storedAssigneeIds.has(person.id)),
    ),
  };
}

export function normalizeActiveTaskViewerIds(
  viewerIds: readonly string[],
  primaryAssigneeIds: readonly string[],
  assistAssigneeIds: readonly string[],
) {
  const assigneeIds = new Set([...primaryAssigneeIds, ...assistAssigneeIds]);
  return [...new Set(viewerIds)].filter((id) => !assigneeIds.has(id));
}

export function normalizeActiveTaskDraft(
  draft: ActiveTaskDraft,
  assistAssigneeIds: readonly string[],
): ActiveTaskDraft {
  return {
    ...draft,
    allowedViewerIds: normalizeActiveTaskViewerIds(
      draft.allowedViewerIds,
      draft.primaryAssigneeIds,
      assistAssigneeIds,
    ),
  };
}

export function buildActiveTaskSubmissionDraft({
  mode,
  draft,
  initialDraft,
  assistAssigneeIds,
}: {
  mode: "add" | "edit";
  draft: ActiveTaskDraft;
  initialDraft: ActiveTaskDraft | null;
  assistAssigneeIds: readonly string[];
}): ActiveTaskDraft {
  const liveOperation = draft.taskType === "LiveOperation";
  return normalizeActiveTaskDraft(
    {
      ...draft,
      // Live Operations do not expose Due date. Existing rows deliberately
      // keep the stored date so editing or changing type never erases legacy
      // reminder and timing behavior; new rows submit no due date.
      dueDate: liveOperation
        ? mode === "edit"
          ? initialDraft?.dueDate ?? ""
          : ""
        : draft.dueDate,
      dutyDate: liveOperation ? draft.dutyDate : "",
      callTime: liveOperation ? draft.callTime : "",
      endDate: liveOperation ? draft.endDate : "",
      endTime: liveOperation ? draft.endTime : "",
      allowedViewerIds: draft.isConfidential ? draft.allowedViewerIds : [],
    },
    assistAssigneeIds,
  );
}

export function activeTaskDraftsEqual(
  left: ActiveTaskDraft,
  right: ActiveTaskDraft,
  assistAssigneeIds: readonly string[],
) {
  const comparable = (draft: ActiveTaskDraft) => {
    const normalized = normalizeActiveTaskDraft(draft, assistAssigneeIds);
    return {
      ...normalized,
      primaryAssigneeIds: [...normalized.primaryAssigneeIds].sort(),
      allowedViewerIds: [...normalized.allowedViewerIds].sort(),
    };
  };
  return JSON.stringify(comparable(left)) === JSON.stringify(comparable(right));
}

export function prepareActiveTaskEditSubmission(
  draft: ActiveTaskDraft,
  initialDraft: ActiveTaskDraft,
  assistAssigneeIds: readonly string[],
) {
  const normalized = buildActiveTaskSubmissionDraft({
    mode: "edit",
    draft,
    initialDraft,
    assistAssigneeIds,
  });
  const initialSubmission = buildActiveTaskSubmissionDraft({
    mode: "edit",
    draft: initialDraft,
    initialDraft,
    assistAssigneeIds,
  });
  return activeTaskDraftsEqual(normalized, initialSubmission, assistAssigneeIds)
    ? null
    : normalized;
}

export type TaskDateField = "dueDate" | "dutyDate" | "endDate";

export type TaskPrerequisiteSchedule = {
  date: string;
  kind: "due" | "duty";
};

export type TaskDateFloorReason =
  | { kind: "today"; date: string }
  | { kind: "eventStart"; date: string }
  | { kind: "prerequisite"; date: string; prerequisiteKind: "due" | "duty" };

type TaskDateScheduleValues = {
  taskType: "Deliverable" | "LiveOperation";
  dueDate: string;
  dutyDate: string;
  callTime: string;
  endDate: string;
  endTime: string;
};

const TASK_DATE_FIELD_LABELS: Record<TaskDateField, string> = {
  dueDate: "due date",
  dutyDate: "duty date",
  endDate: "end date",
};

const taskCalendarDateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export function formatTaskCalendarDate(value: string) {
  return formatDateSafe(taskCalendarDateFormatter, value, value);
}

export function getTaskPrerequisiteScheduleFromDetail(
  detail:
    | Pick<TaskDetail, "is_masked" | "task_type" | "due_date" | "call_time">
    | null,
): TaskPrerequisiteSchedule | null {
  if (!detail || detail.is_masked || !detail.task_type) return null;
  if (detail.task_type === "LiveOperation") {
    const callDate = splitAppTimestamp(detail.call_time)?.date ?? "";
    return callDate ? { date: callDate, kind: "duty" } : null;
  }
  const dueDate = detail.due_date?.slice(0, 10) ?? "";
  return dueDate ? { date: dueDate, kind: "due" } : null;
}

export function getTaskPrerequisiteScheduleFromDraft(
  task:
    | {
        taskType: "Deliverable" | "LiveOperation";
        dueDate: string;
        callDate: string;
      }
    | null
    | undefined,
): TaskPrerequisiteSchedule | null {
  if (!task) return null;
  if (task.taskType === "LiveOperation") {
    return task.callDate ? { date: task.callDate, kind: "duty" } : null;
  }
  return task.dueDate ? { date: task.dueDate, kind: "due" } : null;
}

export function getEffectiveTaskDateFloor({
  today,
  eventStartDate,
  prerequisite,
}: {
  today?: string | null;
  eventStartDate?: string | null;
  prerequisite?: TaskPrerequisiteSchedule | null;
}): TaskDateFloorReason | null {
  let floor: TaskDateFloorReason | null = null;
  const apply = (candidate: TaskDateFloorReason) => {
    if (!floor || candidate.date > floor.date) {
      floor = candidate;
    }
  };
  if (today) apply({ kind: "today", date: today });
  if (eventStartDate) apply({ kind: "eventStart", date: eventStartDate });
  if (prerequisite?.date) {
    apply({
      kind: "prerequisite",
      date: prerequisite.date,
      prerequisiteKind: prerequisite.kind,
    });
  }
  return floor;
}

export function formatTaskDateFloorMessage(
  field: TaskDateField,
  floor: TaskDateFloorReason,
): string {
  const label = TASK_DATE_FIELD_LABELS[field];
  if (floor.kind === "today") {
    return `Choose today or a later ${label}.`;
  }
  const formattedDate = formatTaskCalendarDate(floor.date);
  if (floor.kind === "eventStart") {
    return `The ${label} cannot be before the event start date (${formattedDate}).`;
  }
  const prerequisiteLabel =
    floor.prerequisiteKind === "duty" ? "duty date" : "due date";
  return `The ${label} cannot be before the prerequisite's ${prerequisiteLabel} (${formattedDate}).`;
}

export function getActiveTaskDateInputMax({
  mode,
  value,
  initialValue,
  eventEndDate,
}: {
  mode: "add" | "edit";
  value: string;
  initialValue: string | null;
  eventEndDate: string | null;
}) {
  if (!eventEndDate) return undefined;
  if (
    mode === "edit" &&
    value === initialValue &&
    value > eventEndDate
  ) {
    return undefined;
  }
  return eventEndDate;
}

export function getActiveTaskDateInputMin({
  mode,
  value,
  initialValue,
  today,
  eventStartDate,
  prerequisiteDate,
  prerequisiteChanged = false,
  relatedMin,
}: {
  mode: "add" | "edit";
  value: string;
  initialValue: string | null;
  today?: string | null;
  eventStartDate?: string | null;
  prerequisiteDate?: string | null;
  prerequisiteChanged?: boolean;
  relatedMin?: string;
}): string | undefined {
  const floor = getEffectiveTaskDateFloor({
    today,
    eventStartDate,
    prerequisite: prerequisiteDate
      ? { date: prerequisiteDate, kind: "due" }
      : null,
  })?.date;

  const unchangedSavedDate =
    mode === "edit" && value !== "" && value === initialValue;
  const blockedByReplacementPrerequisite =
    prerequisiteChanged &&
    Boolean(prerequisiteDate) &&
    value < prerequisiteDate!;

  let baseMin: string | undefined = floor;
  if (
    unchangedSavedDate &&
    !blockedByReplacementPrerequisite &&
    floor &&
    value < floor
  ) {
    baseMin = value;
  }

  if (relatedMin && (!baseMin || relatedMin > baseMin)) {
    return relatedMin;
  }
  return baseMin;
}

export function getTaskDateFloorProblem({
  mode,
  draft,
  initialDraft,
  today,
  eventStartDate,
  prerequisite,
  prerequisiteChanged = false,
}: {
  mode: "add" | "edit";
  draft: TaskDateScheduleValues;
  initialDraft: TaskDateScheduleValues | null;
  today?: string | null;
  eventStartDate?: string | null;
  prerequisite?: TaskPrerequisiteSchedule | null;
  prerequisiteChanged?: boolean;
}): { field: TaskDateField; message: string } | null {
  const floor = getEffectiveTaskDateFloor({
    today,
    eventStartDate,
    prerequisite,
  });
  if (!floor) return null;

  const effectiveEndDate = (value: TaskDateScheduleValues) =>
    value.taskType === "LiveOperation"
      ? value.endDate || (value.endTime ? value.dutyDate : "")
      : "";

  const candidates: Array<{
    field: TaskDateField;
    value: string;
    initialValue: string;
  }> = [
    {
      field: "dueDate",
      value:
        draft.taskType === "Deliverable"
          ? draft.dueDate
          : mode === "edit"
            ? initialDraft?.dueDate ?? ""
            : "",
      initialValue:
        initialDraft?.taskType === "Deliverable" || mode === "edit"
          ? initialDraft?.dueDate ?? ""
          : "",
    },
    {
      field: "dutyDate",
      value: draft.taskType === "LiveOperation" ? draft.dutyDate : "",
      initialValue:
        initialDraft?.taskType === "LiveOperation"
          ? initialDraft.dutyDate
          : "",
    },
    {
      field: "endDate",
      value: effectiveEndDate(draft),
      initialValue: initialDraft ? effectiveEndDate(initialDraft) : "",
    },
  ];

  for (const candidate of candidates) {
    if (!candidate.value) continue;
    const changed =
      mode === "add" ||
      !initialDraft ||
      candidate.value !== candidate.initialValue;
    if (changed && candidate.value < floor.date) {
      return {
        field: candidate.field,
        message: formatTaskDateFloorMessage(candidate.field, floor),
      };
    }
    if (
      !changed &&
      prerequisiteChanged &&
      prerequisite?.date &&
      (candidate.field !== "dueDate" || draft.taskType === "Deliverable") &&
      candidate.value < prerequisite.date
    ) {
      return {
        field: candidate.field,
        message: formatTaskDateFloorMessage(candidate.field, {
          kind: "prerequisite",
          date: prerequisite.date,
          prerequisiteKind: prerequisite.kind,
        }),
      };
    }
  }
  return null;
}

export function getTaskPrerequisiteDateConflicts({
  draft,
  prerequisite,
  active,
}: {
  draft: Pick<
    TaskDateScheduleValues,
    "taskType" | "dueDate" | "dutyDate" | "endDate" | "endTime"
  >;
  prerequisite: TaskPrerequisiteSchedule | null;
  active: boolean;
}): Partial<Record<TaskDateField, string>> {
  if (!active || !prerequisite?.date) return {};
  const floor: TaskDateFloorReason = {
    kind: "prerequisite",
    date: prerequisite.date,
    prerequisiteKind: prerequisite.kind,
  };
  const conflicts: Partial<Record<TaskDateField, string>> = {};
  if (draft.taskType === "Deliverable") {
    if (draft.dueDate && draft.dueDate < prerequisite.date) {
      conflicts.dueDate = formatTaskDateFloorMessage("dueDate", floor);
    }
    return conflicts;
  }
  if (draft.dutyDate && draft.dutyDate < prerequisite.date) {
    conflicts.dutyDate = formatTaskDateFloorMessage("dutyDate", floor);
  }
  const effectiveEndDate =
    draft.endDate || (draft.endTime ? draft.dutyDate : "");
  if (
    effectiveEndDate &&
    effectiveEndDate < prerequisite.date &&
    (draft.endDate !== "" || !conflicts.dutyDate)
  ) {
    conflicts.endDate = formatTaskDateFloorMessage("endDate", floor);
  }
  return conflicts;
}

export function getActiveTaskEventEndProblem({
  mode,
  draft,
  initialDraft,
  eventEndDate,
}: {
  mode: "add" | "edit";
  draft: ActiveTaskDraft;
  initialDraft: ActiveTaskDraft | null;
  eventEndDate: string | null;
}) {
  if (!eventEndDate) return null;
  const formattedEndDate = formatTaskCalendarDate(eventEndDate);
  const dueDateChanged =
    draft.taskType === "Deliverable" &&
    (mode === "add" || !initialDraft || draft.dueDate !== initialDraft.dueDate);
  if (draft.taskType === "Deliverable" && dueDateChanged && draft.dueDate > eventEndDate) {
    return {
      field: "dueDate" as const,
      message: `The due date cannot be after the event end date (${formattedEndDate}).`,
    };
  }
  const dutyDateChanged =
    mode === "add" ||
    !initialDraft ||
    draft.dutyDate !== initialDraft.dutyDate;
  const callTimeChanged =
    mode === "add" ||
    !initialDraft ||
    draft.callTime !== initialDraft.callTime;
  const endDateChanged =
    mode === "add" ||
    !initialDraft ||
    draft.endDate !== initialDraft.endDate;
  const endTimeChanged =
    mode === "add" ||
    !initialDraft ||
    draft.endTime !== initialDraft.endTime;
  if (
    draft.taskType === "LiveOperation" &&
    draft.dutyDate > eventEndDate &&
    (dutyDateChanged || callTimeChanged)
  ) {
    return {
      field: "dutyDate" as const,
      message: `The duty date cannot be after the event end date (${formattedEndDate}).`,
    };
  }
  if (
    draft.taskType === "LiveOperation" &&
    draft.endTime !== "" &&
    (draft.endDate || draft.dutyDate) > eventEndDate &&
    (endDateChanged || endTimeChanged)
  ) {
    return {
      field: "endDate" as const,
      message: `The end date cannot be after the event end date (${formattedEndDate}).`,
    };
  }
  return null;
}

export function shouldApplyActiveTaskLoadResult(
  mode: "add" | "edit",
  background: boolean,
) {
  return mode === "add" || !background;
}

export function buildBulkPersonSelection(
  selectedIds: readonly string[],
  visibleIds: readonly string[],
  checked: boolean,
  limit: number,
) {
  let ids: string[];
  if (!checked) {
    const visibleSet = new Set(visibleIds);
    ids = selectedIds.filter((id) => !visibleSet.has(id));
  } else {
    ids = [...new Set([...selectedIds, ...visibleIds])];
  }
  return {
    ids,
    attemptedCount: ids.length,
    exceedsLimit: ids.length > limit,
  };
}

export function buildSinglePersonSelection(
  selectedIds: readonly string[],
  personId: string,
  checked: boolean,
  limit: number,
) {
  const ids = checked
    ? [...new Set([...selectedIds, personId])]
    : selectedIds.filter((id) => id !== personId);
  return {
    ids,
    attemptedCount: ids.length,
    exceedsLimit: ids.length > limit,
  };
}

export function getActiveTaskBulkPresentation(
  committeeName: string,
  availableCommitteeCount: number,
  visibleCommitteeCount: number,
  selectedVisibleCount: number,
) {
  if (availableCommitteeCount === 0) {
    return {
      showControls: false,
      showClear: false,
      emptyMessage: `No active ${committeeName} members`,
    };
  }
  if (visibleCommitteeCount === 0) {
    return {
      showControls: false,
      showClear: false,
      emptyMessage: `No ${committeeName} members match this search`,
    };
  }
  return {
    showControls: true,
    showClear: selectedVisibleCount > 0,
    emptyMessage: null,
  };
}

export type ActiveTaskPickerLimitAttempt = {
  kind: "primary" | "viewer";
  attemptedCount: number;
};

export function nextActiveTaskPickerLimitAttempt(
  action:
    | { type: "overflow"; kind: "primary" | "viewer"; attemptedCount: number }
    | { type: "clear" },
): ActiveTaskPickerLimitAttempt | null {
  if (action.type === "clear") return null;
  const limit = action.kind === "primary" ? 100 : 50;
  return action.attemptedCount > limit
    ? { kind: action.kind, attemptedCount: action.attemptedCount }
    : null;
}

export function activeTaskPickerLimitMessage(
  attempt: ActiveTaskPickerLimitAttempt | null,
) {
  if (!attempt) return null;
  if (attempt.kind === "primary" && attempt.attemptedCount > 100) {
    return "Select up to 100 people.";
  }
  if (attempt.kind === "viewer" && attempt.attemptedCount > 50) {
    return "Select up to 50 additional viewers.";
  }
  return null;
}

export function parseStoredTaskPriority(
  value: unknown,
): ActiveTaskPriority | null | undefined {
  if (value === null) return null;
  if (
    typeof value === "string" &&
    ACTIVE_TASK_PRIORITIES.includes(value as ActiveTaskPriority)
  ) {
    return value as ActiveTaskPriority;
  }
  return undefined;
}

export function buildActiveTaskEditDraft(
  task: TaskDetail,
  controls: TaskEditControlData,
  storedPriority: ActiveTaskPriority,
): ActiveTaskDraft | null {
  if (
    task.is_masked ||
    task.event_status !== "Active" ||
    !task.committee_id ||
    !task.task_type ||
    !controls.can_edit_task
  ) {
    return null;
  }
  const call = splitAppTimestamp(task.call_time) ?? { date: "", time: "" };
  const end = splitAppTimestamp(task.end_time) ?? { date: "", time: "" };
  return {
    title: task.title,
    description: task.description ?? "",
    phase: task.phase?.trim() || "Unphased",
    committeeId: task.committee_id,
    priority: storedPriority,
    taskType: task.task_type,
    dueDate: task.due_date?.slice(0, 10) ?? "",
    dutyDate: call.date,
    callTime: call.time,
    endDate: end.time && end.date !== call.date ? end.date : "",
    endTime: end.time,
    primaryAssigneeIds: controls.primary_assignees.map((person) => person.id),
    isConfidential: controls.is_confidential === true,
    allowedViewerIds: normalizeActiveTaskViewerIds(
      controls.allowed_viewers.map((person) => person.id),
      controls.primary_assignees.map((person) => person.id),
      controls.assist_assignees.map((person) => person.id),
    ),
  };
}

export function canShowBoardTaskEdit(
  viewer: ActiveTaskViewer,
  task: BoardTask,
) {
  return (
    !task.is_masked &&
    !task.phaseComplete &&
    (viewer.role === "Admin" ||
      (viewer.role === "Co-Admin" &&
        viewer.committeeId !== null &&
        viewer.committeeId === task.committee_id))
  );
}

export function canShowTaskPageEdit(
  task: TaskDetail,
  controls: TaskEditControlData | null | undefined,
) {
  return (
    !task.is_masked &&
    !task.phaseComplete &&
    task.event_status === "Active" &&
    controls?.can_edit_task === true
  );
}

export function getCompletedTaskDetailReadOnlyInventory(phaseComplete: boolean) {
  return {
    edit: !phaseComplete,
    assignment: !phaseComplete,
    delete: !phaseComplete,
    dependency: !phaseComplete,
    confidentiality: !phaseComplete,
    leave: !phaseComplete,
    backup: !phaseComplete,
    volunteer: !phaseComplete,
    commentMutations: !phaseComplete,
    workLinkMutations: !phaseComplete,
  };
}

const taskMetadataFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: APP_TIME_ZONE.iana,
});

export function formatTaskMetadataTimestamp(value: string) {
  return formatDateSafe(taskMetadataFormatter, value, "Time unavailable");
}

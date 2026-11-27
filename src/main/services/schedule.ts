import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { app } from "electron";
import { z } from "zod";
import { expiredOneTimeEvents, intentionalOverlap } from "../../shared/schedule-layers";
import { arrangeReminders, dueReminders, isMovableReminder, portableScheduleEvent } from "../../shared/reminders";
import { planTimetableCourseScheduleEdit, prepareTimetableImport, type TimetableScheduleEdit } from "../../shared/timetable";
import { archiveDeletion, discardRecycleEntry } from "./recycle-bin";
import { placeAssistantTask, type RoutineMemory } from "../../shared/task-placement";
import {
  scheduleEventInputSchema,
  scheduleEventSchema,
  type ScheduleEvent,
  type ScheduleEventInput
} from "../../shared/domain";

const scheduleArraySchema = z.array(scheduleEventSchema);
let scheduleWriteChain = Promise.resolve();

function schedulePath(): string {
  return join(app.getPath("userData"), "schedule.json");
}

async function readScheduleFromDisk(): Promise<ScheduleEvent[]> {
  let raw: string;
  try {
    raw = await readFile(schedulePath(), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    console.warn("Unable to read schedule", error);
    return [];
  }

  try {
    return scheduleArraySchema.parse(JSON.parse(raw) as unknown).sort((left, right) =>
      left.startAt.localeCompare(right.startAt)
    );
  } catch (error) {
    const backupPath = `${schedulePath()}.corrupt-${Date.now()}.json`;
    try {
      await rename(schedulePath(), backupPath);
    } catch (backupError) {
      if ((backupError as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw new Error(
        `日程文件无法读取，且无法创建备份：${
          backupError instanceof Error ? backupError.message : String(backupError)
        }`,
        { cause: error }
      );
    }
    console.warn(`Invalid schedule moved to ${backupPath}`, error);
    return [];
  }
}

async function writeSchedule(events: ScheduleEvent[]): Promise<void> {
  await mkdir(dirname(schedulePath()), { recursive: true });
  const temporaryPath = `${schedulePath()}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(
      temporaryPath,
      `${JSON.stringify(events, null, 2)}\n`,
      "utf8"
    );
    await rename(temporaryPath, schedulePath());
  } finally {
    await rm(temporaryPath, { force: true }).catch(() => undefined);
  }
}

type ScheduleMutation<T> = { next: ScheduleEvent[]; result: T; rollback?: () => Promise<void> };
function mutateSchedule<T>(
  mutation: (
    events: ScheduleEvent[]
  ) => ScheduleMutation<T> | Promise<ScheduleMutation<T>>,
  finalize?: (result: T, changes: ReadonlyMap<string, ScheduleEvent>) => T,
  rearrange = true
): Promise<T> {
  const operation = scheduleWriteChain.then(async () => {
    const events = await readScheduleFromDisk();
    const outcome = await mutation(events);
    const arranged = rearrange
      ? arrangeReminders(outcome.next, Date.now())
      : { events: outcome.next, changes: new Map<string, ScheduleEvent>() };
    try {
      if (outcome.next !== events || arranged.changes.size) await writeSchedule(arranged.events);
    }
    catch (error) { await outcome.rollback?.(); throw error; }
    return finalize ? finalize(outcome.result, arranged.changes) : outcome.result;
  });
  scheduleWriteChain = operation.then(
    () => undefined,
    () => undefined
  );
  return operation;
}

function normalizeScheduleEvent(input: ScheduleEventInput): ScheduleEvent {
  const parsed = scheduleEventInputSchema.parse(input);
  const start = new Date(parsed.startAt);
  const end = new Date(parsed.endAt);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) {
    throw new Error("日程时间无效");
  }
  if (end <= start) throw new Error("结束时间必须晚于开始时间");

  return {
    id: parsed.id ?? randomUUID(),
    title: parsed.title,
    location: parsed.location,
    notes: parsed.notes,
    startAt: start.toISOString(),
    endAt: end.toISOString(),
    tentative: parsed.tentative ?? false,
    ...(parsed.timetableCourseId ? { timetableCourseId: parsed.timetableCourseId } : {}),
    ...(parsed.color ? { color: parsed.color } : {}),
    ...(parsed.colorOpacity !== undefined ? { colorOpacity: parsed.colorOpacity } : {}),
    ...(parsed.reminder && { reminder: parsed.reminder }),
    ...Object.fromEntries(["lightCourse", "annotation", "annotationNote", "layer", "parentEventId", "autoDelete", "source"].filter(key => parsed[key as keyof typeof parsed] !== undefined).map(key => [key, parsed[key as keyof typeof parsed]]))
  };
}

function upsertEvents(
  events: ScheduleEvent[],
  additions: ScheduleEvent[]
): ScheduleEvent[] {
  const byId = new Map(events.map((event) => [event.id, event]));
  for (const event of additions) byId.set(event.id, event);
  return [...byId.values()].sort((left, right) =>
    left.startAt.localeCompare(right.startAt)
  );
}

function overlaps(left: ScheduleEvent, right: ScheduleEvent): boolean {
  if (intentionalOverlap(left, right)) return false;
  return (
    new Date(left.startAt).getTime() < new Date(right.endAt).getTime() &&
    new Date(left.endAt).getTime() > new Date(right.startAt).getTime()
  );
}

export async function listSchedule(): Promise<ScheduleEvent[]> {
  await scheduleWriteChain;
  return readScheduleFromDisk();
}

export async function saveScheduleEvent(input: ScheduleEventInput): Promise<ScheduleEvent> {
  return (await saveScheduleEventWithReminders(input)).event;
}

export function importWorkMessageEvents(inputs: ScheduleEventInput[]): Promise<number> {
  const additions = inputs.map(normalizeScheduleEvent);
  return mutateSchedule(events => {
    const ids = new Set(events.map(event => event.id));
    const slot = (event: ScheduleEvent) => `${event.startAt}\n${event.title.normalize("NFKC").replace(/\s+/g, "").toLowerCase()}`;
    const occupied = new Set(events.map(slot));
    const accepted = additions.filter(event => {
      const key = slot(event);
      if (ids.has(event.id) || occupied.has(key)) return false;
      ids.add(event.id);
      occupied.add(key);
      return true;
    });
    return { next: accepted.length ? upsertEvents(events, accepted) : events, result: accepted.length };
  });
}

function preserveReminder(event: ScheduleEvent, previous?: ScheduleEvent): ScheduleEvent {
  if (!previous?.reminder) return event;
  const timeChanged = previous.startAt !== event.startAt || previous.endAt !== event.endAt;
  // A time selected by the user becomes fixed. Non-time edits keep the current reminder state.
  if (!timeChanged && event.layer !== "overlay") return { ...event, reminder: previous.reminder };
  const notes = previous.reminder.window ? event.notes.replace(/^弹性提醒 · ([^\n]+)，固定日程优先/m, "原弹性时段 · $1") : event.notes;
  return { ...event, notes, reminder: event.layer === "overlay" ? undefined : {} };
}

export async function saveScheduleEventWithReminders(input: ScheduleEventInput, routines?: readonly RoutineMemory[]): Promise<{
  event: ScheduleEvent; adjusted: ScheduleEvent[];
}> {
  const event = normalizeScheduleEvent(input);
  return mutateSchedule((events) => {
    if (event.timetableCourseId && event.autoDelete) throw new Error("课程不能设置为结束后自动删除。");
    if (event.parentEventId) {
      const parent = events.find(value => value.id === event.parentEventId);
      if (!parent || parent.id === event.id || parent.layer === "overlay" || event.layer !== "overlay" || event.startAt < parent.startAt || event.endAt > parent.endAt) throw new Error("叠加安排的时间必须在关联课程或基础日程内。");
    }
    const placed = routines ? placeAssistantTask(event, events, routines, Date.now()) : event;
    const retained = preserveReminder(placed, events.find(value => value.id === event.id));
    if (retained.reminder && (event.timetableCourseId || event.parentEventId)) throw new Error("课程和关联安排不能设置独立提醒。");
    const end = retained.reminder?.window?.endAt;
    if (!input.id && end && Date.parse(end) <= Date.now()) throw new Error("这个提醒时段已经结束，请换个时间。");
    return { next: upsertEvents(events, [retained]), result: { event: retained, adjusted: [] as ScheduleEvent[] } };
  }, (result, changes) => {
    return {
      event: changes.get(event.id) ?? result.event,
      adjusted: [...changes.values()].filter(value => value.id !== event.id)
    };
  });
}

export async function advanceSchedule(canNotify: boolean, now = Date.now()): Promise<{ changed: boolean; due: ScheduleEvent[] }> {
  return mutateSchedule(events => {
    const arranged = arrangeReminders(events, now);
    const expired = new Set(expiredOneTimeEvents(arranged.events, now).map(event => event.id));
    const due = canNotify ? dueReminders(arranged.events, now) : [];
    const dueIds = new Set(due.map(event => event.id));
    const changed = arranged.changes.size > 0 || expired.size > 0 || due.length > 0;
    const next = changed ? arranged.events.filter(event => !expired.has(event.id)).map(event => {
      const unlinked = expired.has(event.parentEventId ?? "") ? { ...event, parentEventId: undefined } : event;
      if (!dueIds.has(event.id)) return unlinked;
      return { ...unlinked, reminder: { ...unlinked.reminder, deliveredAt: new Date(now).toISOString() } };
    }) : events;
    return { next, result: { changed, due } };
  }, undefined, false);
}

export async function saveScheduleEventsWithoutConflicts(
  inputs: ScheduleEventInput[]
): Promise<ScheduleEvent[]> {
  const additions = inputs.map(normalizeScheduleEvent);
  if (additions.length === 0) return [];

  return mutateSchedule((events) => {
    const additionIds = new Set(additions.map((event) => event.id));
    const now = Date.now();
    const occupied = events.filter((event) => !additionIds.has(event.id) && !isMovableReminder(event, now));
    const accepted: ScheduleEvent[] = [];
    for (const event of [...additions].sort((left, right) =>
      left.startAt.localeCompare(right.startAt)
    )) {
      const conflict = occupied.find((candidate) => overlaps(event, candidate));
      if (conflict) {
        throw new Error(
          `日程冲突：「${event.title}」与「${conflict.title}」时间重叠`
        );
      }
      occupied.push(event);
      accepted.push(event);
    }
    return {
      next: upsertEvents(events, accepted),
      result: accepted
    };
  });
}

export async function deleteScheduleEvent(id: string): Promise<void> {
  if (!/^[a-zA-Z0-9-]+$/.test(id)) throw new Error("Invalid schedule id");
  await mutateSchedule(async events => {
    const event = events.find(value => value.id === id);
    if (!event) return { next: events, result: undefined };
    const linkedChildren = events.filter(value => value.parentEventId === id).map(value => value.id);
    const entry = await archiveDeletion({ type: "schedule", event, linkedChildren });
    return {
      next: events.filter(value => value.id !== id).map(value => value.parentEventId === id ? { ...value, parentEventId: undefined } : value),
      result: undefined,
      rollback: () => discardRecycleEntry(entry).catch(console.warn),
    };
  });
}

export function restoreScheduleEvent(saved: ScheduleEvent, linkedChildren: string[]): Promise<void> {
  return mutateSchedule(events => {
    const canLink = (child: ScheduleEvent, parent: ScheduleEvent) => child.layer === "overlay" && parent.layer !== "overlay" && child.startAt >= parent.startAt && child.endAt <= parent.endAt;
    const parent = events.find(event => event.id === saved.parentEventId);
    const restored = {
      ...saved,
      parentEventId: parent && canLink(saved, parent) ? parent.id : undefined,
      autoDelete: saved.autoDelete && Date.parse(saved.endAt) <= Date.now() ? false : saved.autoDelete,
    };
    const existing = events.find(event => event.id === saved.id);
    if (existing) {
      if (JSON.stringify(existing) === JSON.stringify(restored)) return { next: events, result: undefined };
      throw new Error("日程已经存在，请检查该日期上的安排。");
    }
    const reattached = events.map(event => linkedChildren.includes(event.id) && !event.parentEventId && canLink(event, restored)
      ? { ...event, parentEventId: restored.id } : event);
    return { next: upsertEvents(reattached, [restored]), result: undefined };
  });
}

/** Apply validated peer updates as one schedule write; never accepts filesystem locations. */
export async function applySynchronizedEvents(input:{id:string;deleted:boolean;data?:unknown}[]):Promise<void>{
  const records=input.map(record=>({id:z.string().uuid().parse(record.id),deleted:record.deleted,event:record.deleted?null:scheduleEventSchema.parse(record.data)}));
  for(const record of records)if(record.event&&(record.event.id!==record.id||Date.parse(record.event.endAt)<=Date.parse(record.event.startAt)||record.event.timetableCourseId&&record.event.autoDelete))throw Error('同步日程的时间或身份无效。');
  await mutateSchedule(events => {
    const byId = new Map(events.map(event => [event.id, event]));
    for (const record of records) {
      if (record.deleted) byId.delete(record.id);
      else {
        const current = byId.get(record.id);
        const incoming = portableScheduleEvent(record.event!);
        const autoDelete = current?.reminder?.window && !current.reminder.deliveredAt &&
          incoming.autoDelete === false ? current.autoDelete : incoming.autoDelete;
        byId.set(record.id, preserveReminder({ ...incoming, autoDelete }, current));
      }
    }
    const next = [...byId.values()].map(event => event.parentEventId && !byId.has(event.parentEventId)
      ? { ...event, parentEventId: undefined }
      : event);
    return { next, result: undefined };
  });
}

export async function importTimetableEvents(input: unknown): Promise<{ imported: number; skipped: number }> {
  // Ignore renderer-supplied IDs; importing cannot replace an existing event.
  const inputs = z.array(scheduleEventInputSchema.omit({ id: true })).min(1).max(5000).parse(input);
  const normalized = inputs.map(normalizeScheduleEvent);
  return mutateSchedule(events => {
    const now = Date.now();
    const { additions, skipped } = prepareTimetableImport(normalized, events.filter(event => !isMovableReminder(event, now)));
    return { next: upsertEvents(events, additions), result: { imported: additions.length, skipped } };
  });
}

export async function updateTimetableCourseEvents(
  edit: TimetableScheduleEdit,
  persistWorkbook: () => Promise<void>,
  restoreWorkbook: () => Promise<void>
): Promise<number> {
  return mutateSchedule(async events => {
    const { next, updated } = planTimetableCourseScheduleEdit(events, edit);
    scheduleArraySchema.parse(next);
    await persistWorkbook();
    return { next, result: updated, rollback: restoreWorkbook };
  });
}

import { z } from "zod";
import { focusRemaining, type FocusSnapshot } from "./focus.ts";

export const focusSyncRequest = "capability:focus-dnd/v1";
export const focusSyncRenewalMs = 20_000;
export const focusSyncLeaseMs = 55_000;
export const focusSyncMessageSchema = z.object({
  type: z.literal("focus-dnd"),
  remainingMs: z.number().int().min(0).max(focusSyncLeaseMs),
}).strict();

export function focusSyncLease(snapshot: FocusSnapshot): number {
  const { session, now } = snapshot;
  return session?.phase === "focus" && session.status === "running"
    ? Math.min(Math.ceil(focusRemaining(session, now)), focusSyncLeaseMs)
    : 0;
}

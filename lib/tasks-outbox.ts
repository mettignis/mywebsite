import { randomUUID } from "node:crypto";
import { admin } from "@/lib/supabase-admin";
import { createTask, deleteTask, getTask, updateTask, TweekError } from "@/lib/tweek";
import { defaultTarget, toRow } from "@/lib/tweek-model";

export type PendingTweekChange = { revision: string; patch: Record<string, unknown>; deleted?: boolean; creating?: boolean };
export const isLocalTweekId = (id: string) => id.startsWith("local:");

// A shared lease prevents two explicit syncs from exporting the same new task.
export async function withSyncLease<T>(work: () => Promise<T>): Promise<T | null> {
  const db = admin();
  const key = "tweek_sync_lease";
  const value = { token: randomUUID(), expiresAt: new Date(Date.now() + 180_000).toISOString() };
  const { error } = await db.from("tw_sync_state").insert({ key, value });
  if (error) {
    if (error.code !== "23505") throw new Error(error.message);
    const { data: old, error: readError } = await db.from("tw_sync_state").select("value").eq("key", key).maybeSingle();
    if (readError) throw new Error(readError.message);
    if (!old?.value?.token || Date.parse(old.value.expiresAt) > Date.now()) return null;
    const { data, error: claimError } = await db.from("tw_sync_state")
      .update({ value, updated_at: new Date().toISOString() }).eq("key", key)
      .eq("value->>token", old.value.token).select("key").maybeSingle();
    if (claimError) throw new Error(claimError.message);
    if (!data) return null;
  }
  try { return await work(); }
  finally { await db.from("tw_sync_state").delete().eq("key", key).eq("value->>token", value.token); }
}

export async function flushPendingTasks() {
  const db = admin();
  for (;;) {
    const { data: rows, error } = await db.from("tw_tasks").select("*")
      .not("local->tweek_pending", "is", null).order("created_at").limit(100);
    if (error) throw new Error(error.message);
    if (!rows?.length) return;
    for (let row of rows) {
      let pending = row.local.tweek_pending as PendingTweekChange;
      let remoteId = row.tweek_id as string;
      if (pending.deleted || row.deleted_at) {
        if (!isLocalTweekId(remoteId)) {
          try { await deleteTask(remoteId); }
          catch (e) { if (!(e instanceof TweekError && e.status === 404)) throw e; }
        }
      } else {
        if (isLocalTweekId(remoteId)) {
          if (pending.creating) throw new Error("A pending task creation needs verification in Tweek before retrying, to avoid duplicates.");
          const target = await defaultTarget();
          pending = { ...pending, revision: randomUUID(), creating: true };
          const { data: marked, error: markError } = await db.from("tw_tasks")
            .update({ local: { ...row.local, tweek_pending: pending } }).eq("id", row.id)
            .eq("local->tweek_pending->>revision", row.local.tweek_pending.revision).select("*").maybeSingle();
          if (markError) throw new Error(markError.message);
          if (!marked) throw new Error("A task changed during sync. Please sync again.");
          row = marked;
          const body: Record<string, unknown> = { ...pending.patch, calendarId: row.calendar_id === "local" ? target.calendarId : row.calendar_id, gcal: false };
          if (!body.date) body.listId = body.listId || target.listId;
          try { remoteId = (await createTask(body)).id; }
          catch (e) {
            if (e instanceof TweekError && e.status < 500) {
              await db.from("tw_tasks").update({ local: { ...row.local, tweek_pending: { ...pending, creating: false } } })
                .eq("id", row.id).eq("local->tweek_pending->>revision", pending.revision);
            }
            throw e;
          }
          // Save the identity before another API call: a retry updates, never recreates.
          const { error: idError } = await db.from("tw_tasks").update({ tweek_id: remoteId }).eq("id", row.id);
          if (idError) throw new Error(idError.message);
        } else if (Object.keys(pending.patch).length) await updateTask(remoteId, pending.patch);
      }
      const local = { ...row.local };
      delete local.tweek_pending;
      const remote = pending.deleted || row.deleted_at ? {} : toRow(await getTask(remoteId), row.calendar_id);
      const { data: saved, error: saveError } = await db.from("tw_tasks")
        .update({ ...remote, local }).eq("id", row.id)
        .eq("local->tweek_pending->>revision", pending.revision).select("id").maybeSingle();
      if (saveError) throw new Error(saveError.message);
      if (!saved) throw new Error("A task changed during sync. Your newer changes are saved; please sync again.");
    }
  }
}

import { admin } from "@/lib/supabase-admin";
import {
  getCalendars, getCustomColors, getTask, listTasks, TweekError, type TweekTask,
} from "@/lib/tweek";

import { toRow, diff, eventType, snapshot, refreshTarget, type Row } from "@/lib/tweek-model";
import { getState, setState, getTweekSyncEnabled } from "@/lib/tasks-state";
import { flushPendingTasks, withSyncLease } from "@/lib/tasks-outbox";
import { extendSeries } from "@/lib/series";

const TZ = "Europe/Rome";
const DAY = 86400000;
const iso = (d: Date) => d.toISOString().slice(0, 10);

// Colori personalizzati creati nell'app Tweek: servono solo per mostrarne la tinta giusta.
const BUILTIN = new Set(["blank", "pink", "yellowish", "cornflower", "mango", "greenish", "lilac", "grey", "black", "white"]);
async function syncTweekColors() {
  try {
    const seen = new Map<string, { id: string; bg: string; fg: string }>();
    for (const c of await getCustomColors()) {
      if (!BUILTIN.has(c.id) && !seen.has(c.id)) seen.set(c.id, { id: c.id, bg: c.backgroundColor, fg: c.color });
    }
    await setState("tweek_colors", [...seen.values()]);
  } catch { /* non indispensabile */ }
}

// ---------- assorbimento dei task remoti nel DB locale ----------

const COLS =
  "id,local,updated_at,tweek_id,hash,deleted_at,text,done,date,list_id,color,note,checklist,freq,recurrence,dt_start,iso_date,recurring_todo_id,is_virtual";

async function absorb(tasks: TweekTask[], calendarId: string, imported: boolean) {
  const db = admin();
  const rows = tasks.map((t) => toRow(t, calendarId));
  let created = 0, updated = 0;
  const nowIso = new Date().toISOString();

  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    const { data: existing, error } = await db
      .from("tw_tasks").select(COLS).in("tweek_id", chunk.map((r) => r.tweek_id));
    if (error) throw new Error(error.message);
    const byId = new Map((existing ?? []).map((e) => [e.tweek_id as string, e]));

    const inserts: Row[] = [];
    const events: Record<string, unknown>[] = [];

    for (const r of chunk) {
      const old = byId.get(r.tweek_id);
      if (!old) { inserts.push(r); continue; }
      if (old.local?.tweek_pending) continue;
      if (old.hash === r.hash && !old.deleted_at) continue;

      const ch = diff(old, r);
      const patch: Record<string, unknown> = { ...r, updated_at: nowIso, deleted_at: null };
      if ("done" in ch) patch.completed_at = r.done ? nowIso : null;
      const { data: saved, error: e2 } = await db.from("tw_tasks").update(patch).eq("id", old.id)
        .eq("updated_at", old.updated_at).is("local->tweek_pending", null).select("id").maybeSingle();
      if (e2) throw new Error(e2.message);
      if (!saved) continue;
      updated++;
      events.push({
        task_id: old.id, tweek_id: r.tweek_id, source: "tweek", snapshot: snapshot(r),
        type: old.deleted_at ? "restored" : eventType(ch), changes: ch,
      });
    }

    if (inserts.length) {
      const withDone = inserts.map((r) => ({ ...r, completed_at: r.done ? nowIso : null }));
      const { data: ins, error: e3 } = await db
        .from("tw_tasks").upsert(withDone, { onConflict: "tweek_id", ignoreDuplicates: true })
        .select("id,tweek_id,text,date,done");
      if (e3) throw new Error(e3.message);
      created += ins?.length ?? 0;
      for (const t of ins ?? []) {
        events.push({
          task_id: t.id, tweek_id: t.tweek_id, source: "tweek", snapshot: snapshot(t),
          type: imported ? "imported" : "created", changes: null,
        });
      }
    }
    if (events.length) await db.from("tw_task_events").insert(events);
  }
  return { created, updated };
}

async function listAllStored(calendarId: string) {
  const out: TweekTask[] = [];
  let cursor: string | undefined;
  do {
    const r = await listTasks({ calendarId, startAt: cursor });
    out.push(...r.data);
    cursor = r.nextDocId ?? undefined;
  } while (cursor);
  // Salta le "basi" delle serie ricorrenti: le occorrenze arrivano dalla finestra espansa.
  return out.filter((t) => !(t.freq && !t.recurringTodoId));
}

// Segue tutte le pagine anche per le query filtrate: una pagina incompleta
// farebbe sembrare mancanti task esistenti, causando GET individuali inutili.
async function listFilteredTasks(params: Record<string, string | undefined>) {
  const tasks: TweekTask[] = [];
  let cursor: string | undefined;
  do {
    const page = await listTasks({ ...params, startAt: cursor });
    tasks.push(...page.data);
    cursor = page.nextDocId ?? undefined;
  } while (cursor);
  return tasks;
}

// ---------- sync principale ----------

export type SyncResult = {
  skipped?: boolean; disabled?: boolean; busy?: boolean; generated?: number; created: number; updated: number; removed: number; calendars: number;
};

export async function runSync(opts: { force?: boolean; full?: boolean } = {}): Promise<SyncResult> {
  const skipped = { skipped: true, created: 0, updated: 0, removed: 0, calendars: 0 };
  if (!(await getTweekSyncEnabled())) return { ...skipped, disabled: true };
  return (await withSyncLease(async () => {
    const result = await performSync(opts);
    return { ...result, generated: result.skipped ? 0 : await extendSeries() };
  })) ?? { ...skipped, busy: true };
}

async function performSync(opts: { force?: boolean; full?: boolean }): Promise<SyncResult> {
  const minSec = Number(process.env.SYNC_MIN_INTERVAL_SECONDS ?? 300);
  const last = await getState<{ at: string }>("last_sync");
  if (!opts.force && !opts.full && last && Date.now() - new Date(last.at).getTime() < minSec * 1000) {
    return { skipped: true, created: 0, updated: 0, removed: 0, calendars: 0 };
  }

  const db = admin();
  const now = Date.now();
  const from = iso(new Date(now - 21 * DAY));
  const to = iso(new Date(now + 70 * DAY)); // finestra di 91 giorni (max consentito: 92)
  const res: SyncResult = { created: 0, updated: 0, removed: 0, calendars: 0 };

  await flushPendingTasks();
  const cals = await getCalendars();
  await refreshTarget(cals);
  await syncTweekColors();

  for (const cal of cals) {
    res.calendars++;
    const map = new Map<string, TweekTask>();

    if (opts.full) for (const t of await listAllStored(cal.id)) map.set(t.id, t);

    const dated = await listFilteredTasks({
      calendarId: cal.id, expand: "occurrences", dateFrom: from, dateTo: to, timezone: TZ,
    });
    for (const t of dated) map.set(t.id, t);

    const someday = await listFilteredTasks({ calendarId: cal.id, someday: "true" });
    for (const t of someday) map.set(t.id, t);

    const r = await absorb([...map.values()], cal.id, !!opts.full && !last);
    res.created += r.created;
    res.updated += r.updated;

    // Task locali dentro la finestra che Tweek non restituisce più: li verifico uno a uno
    // (potrebbero essere solo stati spostati fuori finestra, non cancellati).
    const { data: local } = await db
      .from("tw_tasks").select("id,tweek_id,text,date,done,updated_at")
      .is("local->tweek_pending", null).eq("calendar_id", cal.id).is("deleted_at", null)
      .or(`and(date.gte.${from},date.lte.${to}),and(date.is.null,list_id.not.is.null)`);

    const missing = (local ?? []).filter((l) => !map.has(l.tweek_id)).slice(0, 25);
    for (const m of missing) {
      try {
        const t = await getTask(m.tweek_id);
        const x = await absorb([t], cal.id, false);
        res.updated += x.updated;
      } catch (e) {
        if (e instanceof TweekError && e.status === 404) {
          const { data: removed, error: removeError } = await db.from("tw_tasks").update({ deleted_at: new Date().toISOString() })
            .eq("id", m.id).eq("updated_at", m.updated_at).is("local->tweek_pending", null).select("id").maybeSingle();
          if (removeError) throw new Error(removeError.message);
          if (!removed) continue;
          await db.from("tw_task_events").insert({
            task_id: m.id, tweek_id: m.tweek_id, type: "deleted", source: "tweek",
            snapshot: snapshot(m), changes: null,
          });
          res.removed++;
        } else throw e;
      }
    }
  }

  await setState("last_sync", { at: new Date().toISOString(), ...res });
  return res;
}

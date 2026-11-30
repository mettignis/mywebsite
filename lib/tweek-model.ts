import { createHash } from "node:crypto";
import { getCalendars, type TweekTask } from "@/lib/tweek";
import { getState, setState } from "@/lib/tasks-state";

// ---------- normalizzazione ----------

function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === "object") {
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, x]) => [k, sortKeys(x)])
    );
  }
  return v;
}
const stable = (v: unknown) => JSON.stringify(sortKeys(v ?? null));

export function toRow(t: TweekTask, fallbackCalendarId = "") {
  const row = {
    tweek_id: t.id,
    calendar_id: t.calendarId ?? fallbackCalendarId,
    text: t.text ?? "",
    done: !!t.done,
    date: t.date ?? null,
    list_id: t.listId ?? null,
    color: !t.color || t.color === "blank" ? null : t.color,
    note: t.note || null,
    checklist: t.checklist && t.checklist.length ? t.checklist : null,
    freq: t.freq || null,
    recurrence: t.recurrence || null,
    dt_start: t.dtStart ?? null,
    iso_date: t.isoDate ?? null,
    recurring_todo_id: t.recurringTodoId ?? null,
    is_virtual: !!t.virtual,
  };
  return { ...row, hash: createHash("sha1").update(stable(row)).digest("hex") };
}
export type Row = ReturnType<typeof toRow>;

export function diff(old: Record<string, unknown>, next: Row) {
  const ch: Record<string, [unknown, unknown]> = {};
  for (const k of Object.keys(next)) {
    if (k === "hash") continue;
    const a = old[k] ?? null;
    const b = (next as Record<string, unknown>)[k] ?? null;
    if (stable(a) !== stable(b)) ch[k] = [a, b];
  }
  return ch;
}

export function eventType(ch: Record<string, [unknown, unknown]>) {
  if ("done" in ch) return ch.done[1] ? "completed" : "reopened";
  if ("date" in ch || "list_id" in ch || "sort" in ch) return "moved";
  return "updated";
}

export const snapshot = (r: { text?: string; date?: string | null; done?: boolean }) => ({
  text: r.text, date: r.date ?? null, done: !!r.done,
});

export type Target = {
  calendarId: string; listId: string | null; lists?: { id: string; name: string }[];
};

export async function defaultTarget(options: { localOnly?: boolean } = {}): Promise<Target> {
  const cached = await getState<Target>("default_target");
  if (cached?.lists) return cached; // i target salvati prima delle liste vanno rinfrescati
  if (options.localOnly) return cached ?? { calendarId: "local", listId: null, lists: [] };
  return refreshTarget(await getCalendars());
}
export async function refreshTarget(cals: Awaited<ReturnType<typeof getCalendars>>) {
  const c = cals.find((x) => x.isDefault) ?? cals[0];
  const lists = (c.lists ?? []).map((l) => ({ id: l.id, name: l.name ?? "" }));
  const t: Target = { calendarId: c.id, listId: lists[0]?.id ?? null, lists };
  await setState("default_target", t);
  return t;
}


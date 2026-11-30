import { admin } from "@/lib/supabase-admin";

export async function getState<T = unknown>(key: string): Promise<T | null> {
  const { data, error } = await admin().from("tw_sync_state").select("value").eq("key", key).maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.value as T) ?? null;
}
export async function setState(key: string, value: unknown) {
  const { error } = await admin().from("tw_sync_state").upsert({ key, value, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}


export const TWEEK_SYNC_ENABLED = "tweek_sync_enabled";
export async function getTweekSyncEnabled() { return (await getState<boolean>(TWEEK_SYNC_ENABLED)) !== false; }

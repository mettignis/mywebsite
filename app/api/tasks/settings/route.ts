import { NextRequest, NextResponse } from "next/server";
import { guard } from "@/lib/tasks-auth";
import { setState, TWEEK_SYNC_ENABLED } from "@/lib/tasks-state";

export async function PATCH(req: NextRequest) {
  const denied = await guard();
  if (denied) return denied;
  const body = await req.json().catch(() => null);
  if (typeof body?.tweekSyncEnabled !== "boolean") {
    return NextResponse.json({ error: "tweekSyncEnabled must be a boolean" }, { status: 400 });
  }
  try {
    await setState(TWEEK_SYNC_ENABLED, body.tweekSyncEnabled);
    return NextResponse.json({ tweekSyncEnabled: body.tweekSyncEnabled }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ error: "Could not save the sync setting. Please retry." }, { status: 500 });
  }
}

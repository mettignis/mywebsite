import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import { guard } from "@/lib/tasks-auth";
import { privateFile } from "@/lib/research/vault";
import { privateHeaders } from "@/lib/research/auth";
import { vaultPathFromParams } from "@/lib/research/model";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, context: { params: Promise<{ path: string[] }> }) {
  const denied = await guard();
  if (denied) return denied;
  const { path } = await context.params;
  const file = vaultPathFromParams(path);
  const resource = file ? await privateFile(file) : null;
  if (!resource) return new Response("Not found", { status: 404, headers: privateHeaders });
  if (!resource.size) return new Response(null, { headers: { ...privateHeaders, "Content-Type": resource.type } });
  let start = 0, end = resource.size - 1;
  const range = req.headers.get("range");
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) return new Response(null, { status: 416, headers: { ...privateHeaders, "Content-Range": `bytes */${resource.size}` } });
    if (!match[1]) start = Math.max(0, resource.size - Number(match[2]));
    else { start = Number(match[1]); if (match[2]) end = Math.min(end, Number(match[2])); }
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= resource.size) {
      return new Response(null, { status: 416, headers: { ...privateHeaders, "Content-Range": `bytes */${resource.size}` } });
    }
  }
  const stream = createReadStream(resource.file, { start, end });
  req.signal.addEventListener("abort", () => stream.destroy(), { once: true });
  return new Response(Readable.toWeb(stream) as ReadableStream, {
    status: range ? 206 : 200,
    headers: { ...privateHeaders, "Content-Type": resource.type, "Accept-Ranges": "bytes",
      "Content-Length": String(end - start + 1), "Content-Disposition": "inline",
      ...(range ? { "Content-Range": `bytes ${start}-${end}/${resource.size}` } : {}),
    },
  });
}

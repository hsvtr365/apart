import { spawn } from "node:child_process";
import path from "node:path";
import { existsSync } from "node:fs";
import { z } from "zod";

const birth = z.object({
  mode: z.enum(["daily", "life"]),
  birth: z.string().regex(/^(19|20)\d{2}-\d{2}-\d{2}$/),
  calendar: z.enum(["solar", "lunar"]),
  leap: z.boolean(),
  time: z.string().regex(/^$|^(?:[01]\d|2[0-3]):[0-5]\d$/),
  gender: z.enum(["", "male", "female"]),
});
const question = z.object({
  mode: z.literal("question"),
  question: z.string().trim().min(1).max(200),
  moment: z.string().regex(/^(19|20)\d{2}-\d{2}-\d{2}T\d{2}:\d{2}$/),
});
const reply = (data: unknown, status: number) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
let active = 0;
export async function POST(req: Request) {
  if (!req.headers.get("content-type")?.startsWith("application/json"))
    return reply(null, 415);
  const reader = req.body?.getReader();
  if (!reader) return reply(null, 400);
  let size = 0;
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > 4096) {
      await reader.cancel();
      return reply(null, 413);
    }
    chunks.push(value);
  }
  let input;
  try {
    input = z
      .union([birth, question])
      .parse(JSON.parse(Buffer.concat(chunks).toString()));
  } catch {
    return reply(null, 400);
  }
  if (active >= 4) return reply(null, 429);
  active++;
  try {
    const local = path.resolve("fortune/.venv/bin/python");
    const child = spawn(
      process.env.FORTUNE_PYTHON ||
        (existsSync(local)
          ? local
          : process.platform === "win32"
            ? "python"
            : "python3"),
      ["-B", path.resolve("fortune/readings.py")],
      {
        stdio: ["pipe", "pipe", "ignore"],
        windowsHide: true,
        timeout: 6000,
        env: { ...process.env, PYTHONIOENCODING: "utf-8" },
      },
    );
    const result = await new Promise<{ code: number | null; text: string }>(
      (resolve, reject) => {
        let text = "";
        child.stdout.on("data", (chunk) => {
          text += chunk.toString("ascii");
        });
        child.on("error", reject);
        child.on("close", (code) => resolve({ code, text }));
        child.stdin.on("error", () => {});
        child.stdin.end(JSON.stringify(input));
      },
    );
    if (result.code === 2) return reply(null, 422);
    if (result.code !== 0) return reply(null, 503);
    return reply({ lines: JSON.parse(result.text) }, 200);
  } catch {
    return reply(null, 503);
  } finally {
    active--;
  }
}

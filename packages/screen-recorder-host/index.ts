import { spawn, execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({ name: "screen-recorder", version: "0.1.0" });

type Rec = { proc: import("node:child_process").ChildProcessWithoutNullStreams; outPath: string };
let active: Rec | null = null;

/* ------------ Tools ------------ */

// 1) List macOS AVFoundation devices (video/audio)
server.registerTool(
  "list_devices",
  { title: "List Devices", description: "Lists macOS avfoundation capture devices" },
  async () => {
    try {
      // ffmpeg prints device list to stderr for -list_devices
      execFileSync("ffmpeg", ["-f", "avfoundation", "-list_devices", "true", "-i", ""], { stdio: "inherit" });
      return { content: [{ type: "text", text: "Listed devices above (stderr)." }] };
    } catch (e: any) {
      const msg = e?.stderr?.toString?.() || e?.message || String(e);
      return { content: [{ type: "text", text: msg }] };
    }
  }
);

// 2) Position frontmost Google Chrome window via AppleScript
const PositionArgs = {
  x: z.number().int().default(0),
  y: z.number().int().default(80),
  width: z.number().int().default(1280),
  height: z.number().int().default(720)
};
server.registerTool(
  "position_chrome",
  { title: "Position Chrome", description: "Positions Google Chrome window", inputSchema: PositionArgs },
  async (input) => {
    const { x, y, width, height } = z.object(PositionArgs).parse(input);
    const script = `
      on run argv
        set x to (item 1 of argv) as integer
        set y to (item 2 of argv) as integer
        set w to (item 3 of argv) as integer
        set h to (item 4 of argv) as integer
        tell application "Google Chrome"
          activate
          if (count of windows) is 0 then make new window
          set bounds of front window to {x, y, x + w, y + h}
        end tell
      end run
    `;
    const tmp = join("/tmp", `position-chrome-${Date.now()}.scpt`);
    await writeFile(tmp, script, "utf8");
    execFileSync("osascript", [tmp, String(x), String(y), String(width), String(height)], { stdio: "inherit" });
    return { content: [{ type: "text", text: `Chrome positioned at ${x},${y} ${width}x${height}` }] };
  }
);

// 3) Start recording a screen region using ffmpeg/avfoundation
const StartArgs = {
  x: z.number().int().default(0),
  y: z.number().int().default(80),
  width: z.number().int().default(1280),
  height: z.number().int().default(720),
  fps: z.number().int().positive().default(30),
  durationSec: z.number().int().positive().optional(),
  device: z.string().default("1:none"), // main display, no audio (use list_devices to confirm)
  outPath: z.string().default(() => `/tmp/recording-${Date.now()}.mp4`)
};
server.registerTool(
  "start_recording",
  {
    title: "Start Recording",
    description: "Begins a macOS screen recording of a region (ffmpeg/avfoundation)",
    inputSchema: StartArgs
  },
  async (input) => {
    if (active) {
      return { content: [{ type: "text", text: `Recording already active: ${active.outPath}` }], structuredContent: { outPath: active.outPath } };
    }
    const { x, y, width, height, fps, durationSec, device, outPath } = z.object(StartArgs).parse(input);

    const args = [
      "-y",
      "-f", "avfoundation",
      "-framerate", String(fps),
      "-pix_fmt", "uyvy422",
      "-i", device, // e.g., "1:none"
      ...(durationSec ? ["-t", String(durationSec)] : []),
      "-filter:v", `crop=${width}:${height}:${x}:${y}`,
      outPath
    ];

    const proc = spawn("ffmpeg", args, { stdio: "pipe" });
    active = { proc, outPath };

    proc.on("exit", () => { active = null; });

    return {
      content: [{ type: "text", text: `Recording started → ${outPath}` }],
      structuredContent: { outPath }
    };
  }
);

// 4) Stop recording (graceful SIGINT to finalize MP4)
server.registerTool(
  "stop_recording",
  { title: "Stop Recording", description: "Stops the active recording and finalizes the MP4" },
  async () => {
    if (!active) return { content: [{ type: "text", text: "No active recording." }], structuredContent: { active: false } };
    const { proc, outPath } = active;
    proc.kill("SIGINT");
    await new Promise<void>((resolve) => proc.on("close", () => resolve()));
    active = null;
    return { content: [{ type: "text", text: `Recording stopped → ${outPath}` }], structuredContent: { outPath } };
  }
);

// 5) Status
server.registerTool(
  "status",
  { title: "Recorder Status", description: "Returns if a recording is active and its output path" },
  async () => {
    return { content: [{ type: "text", text: active ? `Recording → ${active.outPath}` : "Idle" }], structuredContent: { active: !!active, outPath: active?.outPath } };
  }
);

// Transport
const transport = new StdioServerTransport();
await server.connect(transport);

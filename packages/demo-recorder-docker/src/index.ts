// src/index.ts
import { execFile } from "node:child_process";
import { mkdir, cp } from "node:fs/promises";
import { dirname, join, basename } from "node:path";

import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

/* ----------------------------------------------
   Utility: run a CLI command and return stdout/stderr
---------------------------------------------- */
function run(cmd: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      cmd,
      args,
      { maxBuffer: 10 * 1024 * 1024, encoding: "buffer" },
      (
        err: import("node:child_process").ExecFileException | null,
        stdout: Buffer,
        stderr: Buffer
      ) => {
        if (err) reject(new Error(stderr?.toString() || err.message));
        else resolve({ stdout: stdout.toString(), stderr: stderr.toString() });
      }
    );
  });
}

/* ----------------------------------------------
   MCP server
---------------------------------------------- */
const server = new McpServer({ name: "demo-recorder", version: "0.1.1" });

/* ----------------------------------------------
   Zod shapes (ZodRawShape) + full schemas for parsing
   NOTE: registerTool expects shapes; parsing uses object schemas.
---------------------------------------------- */
const ConvertArgs = {
  inputPath: z.string(),
  outBaseName: z.string().default("demo"),
  fps: z.number().int().positive().default(15),
  width: z.number().int().positive().default(1280),
  startSec: z.number().nonnegative().default(0),
  durationSec: z.number().positive().optional(),
  crf: z.number().min(18).max(35).default(23)
};
const ConvertSchema = z.object(ConvertArgs);

const GifArgs = {
  inputPath: z.string(),
  outBaseName: z.string().default("demo"),
  fps: z.number().int().positive().default(15),
  width: z.number().int().positive().default(1280),
  dither: z.enum(["none", "sierra2_4a", "bayer"]).default("sierra2_4a")
};
const GifSchema = z.object(GifArgs);

const OptimizeGifArgs = {
  inputGif: z.string(),
  colors: z.number().int().min(32).max(256).default(256),
  interlace: z.boolean().default(false)
};
const OptimizeGifSchema = z.object(OptimizeGifArgs);

const PublishArgs = {
  inputMp4: z.string(),
  inputGif: z.string().optional(),
  repoRoot: z.string().default(process.cwd()),
  slug: z.string()
};
const PublishSchema = z.object(PublishArgs);

const SnippetArgs = {
  slug: z.string(),
  title: z.string().default("Demo"),
  caption: z.string().default("⚙️ Live system walkthrough"),
  preferGif: z.boolean().default(false)
};
const SnippetSchema = z.object(SnippetArgs);

const ConvertAndPublishArgs = {
  ...ConvertArgs,
  repoRoot: z.string().default(process.cwd()),
  slug: z.string(),
  wantGif: z.boolean().default(true),
  gifColors: z.number().int().min(32).max(256).default(256)
};
const ConvertAndPublishSchema = z.object(ConvertAndPublishArgs);

/* ----------------------------------------------
   Tools
---------------------------------------------- */

// Convert video to trimmed H.264 MP4
server.registerTool(
  "convert_video",
  {
    title: "Convert Video",
    description: "Normalize and trim source video to H264 MP4",
    inputSchema: ConvertArgs
  },
  async (input) => {
    const { inputPath, outBaseName, fps, width, startSec, durationSec, crf } = ConvertSchema.parse(input);
    const outMp4 = join(dirname(inputPath), `${outBaseName}.mp4`);
    const vf = `fps=${fps},scale=${width}:-1:flags=lanczos`;
    const args = [
      "-y",
      "-ss", String(startSec),
      ...(durationSec ? ["-t", String(durationSec)] : []),
      "-i", inputPath,
      "-vf", vf,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf),
      "-pix_fmt", "yuv420p",
      "-an",
      outMp4
    ];
    await run("ffmpeg", args);
    return {
      content: [{ type: "text", text: JSON.stringify({ outMp4 }) }],
      structuredContent: { outMp4 }
    };
  }
);

// Generate high-quality GIF (palettegen/paletteuse)
server.registerTool(
  "gifify",
  {
    title: "GIFify",
    description: "Generate a high-quality GIF via palettegen/paletteuse",
    inputSchema: GifArgs
  },
  async (input) => {
    const { inputPath, outBaseName, fps, width, dither } = GifSchema.parse(input);
    const dir = dirname(inputPath);
    const palette = join(dir, `${outBaseName}-palette.png`);
    const outGif = join(dir, `${outBaseName}.gif`);
    const vfilter = `fps=${fps},scale=${width}:-1:flags=lanczos`;

    await run("ffmpeg", ["-y", "-i", inputPath, "-vf", `${vfilter},palettegen`, palette]);
    await run("ffmpeg", [
      "-y",
      "-i", inputPath,
      "-i", palette,
      "-lavfi", `${vfilter} [x]; [x][1:v] paletteuse=dither=${dither}`,
      "-an",
      outGif
    ]);

    return {
      content: [{ type: "text", text: JSON.stringify({ outGif, palette }) }],
      structuredContent: { outGif, palette }
    };
  }
);

// Optimize GIF with gifsicle
server.registerTool(
  "optimize_gif",
  {
    title: "Optimize GIF",
    description: "Run gifsicle -O3 with optional interlace",
    inputSchema: OptimizeGifArgs
  },
  async (input) => {
    const { inputGif, colors, interlace } = OptimizeGifSchema.parse(input);
    const outGif = join(dirname(inputGif), basename(inputGif).replace(/\.gif$/i, "-optimized.gif"));
    const args = ["-O3", "--colors", String(colors)];
    if (interlace) args.push("--interlace");
    args.push(inputGif, "-o", outGif);
    await run("gifsicle", args);
    return {
      content: [{ type: "text", text: JSON.stringify({ outGif }) }],
      structuredContent: { outGif }
    };
  }
);

// Publish assets into docs/ and create poster
server.registerTool(
  "publish_assets",
  {
    title: "Publish Assets",
    description: "Copy assets into docs/assets/demos/<slug>/ and generate a poster",
    inputSchema: PublishArgs
  },
  async (input) => {
    const { inputMp4, inputGif, repoRoot, slug } = PublishSchema.parse(input);
    const outDir = join(repoRoot, "docs", "assets", "demos", slug);
    await mkdir(outDir, { recursive: true });

    const outMp4 = join(outDir, "demo.mp4");
    await cp(inputMp4, outMp4);

    let outGif: string | undefined;
    if (inputGif) {
      outGif = join(outDir, "demo.gif");
      await cp(inputGif, outGif);
    }

    const poster = join(outDir, "poster.jpg");
    await run("ffmpeg", ["-y", "-i", outMp4, "-ss", "00:00:01.000", "-vframes", "1", poster]);

    return {
      content: [{ type: "text", text: JSON.stringify({ outDir, outMp4, outGif, poster }) }],
      structuredContent: { outDir, outMp4, outGif, poster }
    };
  }
);

// Return MkDocs-ready embed snippet
server.registerTool(
  "mkdocs_snippet",
  {
    title: "MkDocs Snippet",
    description: "Return MkDocs-ready HTML/Markdown to embed the demo",
    inputSchema: SnippetArgs
  },
  async (input) => {
    const { slug, title, caption, preferGif } = SnippetSchema.parse(input);
    const base = `/assets/demos/${slug}`;
    const html = preferGif
      ? `<figure>
  <img src="${base}/demo.gif" alt="${title}" style="border-radius:12px;box-shadow:0 2px 8px rgba(0,0,0,.15);max-width:100%;">
  <figcaption>${caption}</figcaption>
</figure>`
      : `<video autoplay loop muted playsinline controls poster="${base}/poster.jpg" style="border-radius:12px;box-shadow:0 2px 8px rgba(0,0,0,.15);max-width:100%;">
  <source src="${base}/demo.mp4" type="video/mp4">
  <img src="${base}/demo.gif" alt="${title}">
</video>
<p style="margin:.5rem 0 0;color:#666;">${caption}</p>`;

    return {
      content: [{ type: "text", text: html }],
      structuredContent: { snippet: html, assetsPath: `docs${base}` }
    };
  }
);

// One-shot: convert → (gif) → publish → snippet
server.registerTool(
  "convert_and_publish",
  {
    title: "Convert & Publish",
    description: "Pipeline: source video → mp4 (+gif) → publish → mkdocs snippet",
    inputSchema: ConvertAndPublishArgs
  },
  async (input) => {
    const args = ConvertAndPublishSchema.parse(input);

    // 1) Convert to MP4
    const outBaseName = args.outBaseName ?? "demo";
    const convOut = join(dirname(args.inputPath), `${outBaseName}.mp4`);
    const vf = `fps=${args.fps},scale=${args.width}:-1:flags=lanczos`;
    await run("ffmpeg", [
      "-y",
      "-ss", String(args.startSec),
      ...(args.durationSec ? ["-t", String(args.durationSec)] : []),
      "-i", args.inputPath,
      "-vf", vf,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", String(args.crf),
      "-pix_fmt", "yuv420p",
      "-an",
      convOut
    ]);

    // 2) Optional GIF
    let gifPath: string | undefined;
    if (args.wantGif) {
      const palette = join(dirname(convOut), `${outBaseName}-palette.png`);
      const rawGif = join(dirname(convOut), `${outBaseName}.gif`);
      const vfilter = `fps=${args.fps},scale=${args.width}:-1:flags=lanczos`;
      await run("ffmpeg", ["-y", "-i", convOut, "-vf", `${vfilter},palettegen`, palette]);
      await run("ffmpeg", [
        "-y", "-i", convOut, "-i", palette,
        "-lavfi", `${vfilter} [x]; [x][1:v] paletteuse=dither=sierra2_4a`,
        "-an", rawGif
      ]);
      const optimized = join(dirname(rawGif), `${basename(rawGif, ".gif")}-optimized.gif`);
      await run("gifsicle", ["-O3", "--colors", String(args.gifColors), rawGif, "-o", optimized]);
      gifPath = optimized;
    }

    // 3) Publish
    const outDir = join(args.repoRoot, "docs", "assets", "demos", args.slug);
    await mkdir(outDir, { recursive: true });
    const outMp4 = join(outDir, "demo.mp4");
    await cp(convOut, outMp4);

    let outGif: string | undefined;
    if (gifPath) {
      outGif = join(outDir, "demo.gif");
      await cp(gifPath, outGif);
    }

    const poster = join(outDir, "poster.jpg");
    await run("ffmpeg", ["-y", "-i", outMp4, "-ss", "00:00:01.000", "-vframes", "1", poster]);

    const base = `/assets/demos/${args.slug}`;
    const snippet = `<video autoplay loop muted playsinline controls poster="${base}/poster.jpg" style="border-radius:12px;box-shadow:0 2px 8px rgba(0,0,0,.15);max-width:100%;">
  <source src="${base}/demo.mp4" type="video/mp4">
  <img src="${base}/demo.gif" alt="${outBaseName}">
</video>
<p style="margin:.5rem 0 0;color:#666;">⚙️ Live system walkthrough</p>`;

    return {
      content: [{ type: "text", text: JSON.stringify({ outDir, outMp4, outGif, poster, snippet }) }],
      structuredContent: { outDir, outMp4, outGif, poster, snippet }
    };
  }
);
/* ----------------------------------------------
   One-shot CLI mode (bypass MCP for quick testing)
   Run with: MCP_ONESHOT=1 ARGS_JSON='{"inputPath": "...", ...}'
---------------------------------------------- */
async function oneShotConvertAndPublish(input: unknown) {
  const args = ConvertAndPublishSchema.parse(input);

  // 1) Convert to MP4
  const outBaseName = args.outBaseName ?? "demo";
  const convOut = join(dirname(args.inputPath), `${outBaseName}.mp4`);
  const vf = `fps=${args.fps},scale=${args.width}:-1:flags=lanczos`;
  await run("ffmpeg", [
    "-y",
    "-ss", String(args.startSec),
    ...(args.durationSec ? ["-t", String(args.durationSec)] : []),
    "-i", args.inputPath,
    "-vf", vf,
    "-c:v", "libx264", "-preset", "veryfast", "-crf", String(args.crf),
    "-pix_fmt", "yuv420p",
    "-an",
    convOut
  ]);

  // 2) Optional GIF
  let gifPath: string | undefined;
  if (args.wantGif) {
    const palette = join(dirname(convOut), `${outBaseName}-palette.png`);
    const rawGif = join(dirname(convOut), `${outBaseName}.gif`);
    const vfilter = `fps=${args.fps},scale=${args.width}:-1:flags=lanczos`;
    await run("ffmpeg", ["-y", "-i", convOut, "-vf", `${vfilter},palettegen`, palette]);
    await run("ffmpeg", [
      "-y", "-i", convOut, "-i", palette,
      "-lavfi", `${vfilter} [x]; [x][1:v] paletteuse=dither=sierra2_4a`,
      "-an", rawGif
    ]);
    const optimized = join(dirname(rawGif), `${basename(rawGif, ".gif")}-optimized.gif`);
    await run("gifsicle", ["-O3", "--colors", String(args.gifColors), rawGif, "-o", optimized]);
    gifPath = optimized;
  }

  // 3) Publish
  const outDir = join(args.repoRoot, "docs", "assets", "demos", args.slug);
  await mkdir(outDir, { recursive: true });
  const outMp4 = join(outDir, "demo.mp4");
  await cp(convOut, outMp4);

  let outGif: string | undefined;
  if (gifPath) {
    outGif = join(outDir, "demo.gif");
    await cp(gifPath, outGif);
  }

  const poster = join(outDir, "poster.jpg");
  await run("ffmpeg", ["-y", "-i", outMp4, "-ss", "00:00:01.000", "-vframes", "1", poster]);

  const base = `/assets/demos/${args.slug}`;
  const snippet = `<video autoplay loop muted playsinline controls poster="${base}/poster.jpg" style="border-radius:12px;box-shadow:0 2px 8px rgba(0,0,0,.15);max-width:100%;">
  <source src="${base}/demo.mp4" type="video/mp4">
  <img src="${base}/demo.gif" alt="${outBaseName}">
</video>
<p style="margin:.5rem 0 0;color:#666;">⚙️ Live system walkthrough</p>`;

  return { outDir, outMp4, outGif, poster, snippet };
}

if (process.env.MCP_ONESHOT === "1") {
  const json = process.env.ARGS_JSON;
  if (!json) {
    console.error("MCP_ONESHOT=1 requires ARGS_JSON env with JSON arguments.");
    process.exit(1);
  }
  oneShotConvertAndPublish(JSON.parse(json))
    .then(result => {
      console.log(JSON.stringify(result, null, 2));
      process.exit(0);
    })
    .catch(err => {
      console.error(err?.stack || String(err));
      process.exit(1);
    });
  // Important: do NOT start the stdio transport in one-shot mode.
  // Return early.
  // (The lines below must remain AFTER this block.)
}

/* ----------------------------------------------
   Transport (stdio)
---------------------------------------------- */
const transport = new StdioServerTransport();
await server.connect(transport);

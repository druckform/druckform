import { root } from "astro:config/server";
import { fileURLToPath } from "node:url";
import type { APIRoute } from "astro";
import sharp from "sharp";

const file = (path: string) => fileURLToPath(new URL(`public/${path}`, root));

/** The preview image for shared links: the logo beside the first page of the audit. */
export const GET: APIRoute = async () => {
  const logo = await sharp(file("druckform-logo-inverse.svg"), { density: 150 })
    .resize({ width: 480 })
    .toBuffer();
  const page = await sharp(file("samples/security-audit/page-1.webp"))
    .resize({ width: 500 })
    .extract({ left: 0, top: 0, width: 500, height: 566 })
    .toBuffer();
  const image = await sharp({
    create: { width: 1200, height: 630, channels: 3, background: "#231f20" },
  })
    .composite([
      { input: logo, left: 72, top: 274 },
      { input: page, left: 628, top: 64 },
    ])
    .png()
    .toBuffer();
  return new Response(new Uint8Array(image), { headers: { "Content-Type": "image/png" } });
};

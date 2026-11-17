/**
 * Generate PWA icons from public/icon-source.png
 * Run: bun run scripts/generate-icons.ts
 */
import sharp from "sharp";
import fs from "fs";
import path from "path";

const src = path.join(process.cwd(), "public", "icon-source.png");
const pub = path.join(process.cwd(), "public");

async function main() {
  if (!fs.existsSync(src)) {
    console.error("icon-source.png not found");
    process.exit(1);
  }

  // Standard icons
  for (const size of [512, 192, 180, 96, 32]) {
    await sharp(src)
      .resize(size, size, { fit: "cover" })
      .png()
      .toFile(path.join(pub, size === 180 ? "apple-touch-icon.png" : `icon-${size}.png`));
    console.log(`icon-${size}.png done`);
  }

  // Maskable icon: icon content scaled to 78% on emerald bg (safe zone)
  const inner = await sharp(src).resize(400, 400, { fit: "contain", background: { r: 16, g: 185, b: 129, alpha: 1 } }).toBuffer();
  await sharp({
    create: { width: 512, height: 512, channels: 4, background: { r: 16, g: 185, b: 129, alpha: 1 } },
  })
    .composite([{ input: inner, left: 56, top: 56 }])
    .png()
    .toFile(path.join(pub, "icon-maskable-512.png"));
  console.log("icon-maskable-512.png done");

  // favicon.ico via 32px png (Next serves icon.png automatically if in app dir)
  await sharp(src).resize(64, 64, { fit: "cover" }).png().toFile(path.join(pub, "favicon.png"));
  console.log("favicon.png done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { HEADLINE } from "../src/indexPage.js";

// Renders public/og.png, the 1200×630 card link previews show for afterword.fyi
// (OG_IMAGE in src/indexPage.js). Run it by hand when the headline changes and commit
// the PNG: the Vercel build has no browser. Needs Playwright with Chromium
// (`require("playwright")`); it is not a dependency of this project.
// Same tokens as DESIGN.md (The Index Card): white stock, blue rulings, one red
// rule, Source Serif 4 for the headline.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "public", "og.png");

export async function ogHtml() {
  const font = (await readFile(path.join(ROOT, "public", "fonts", "SourceSerif4-Semibold-latin.woff2"))).toString("base64");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:"Source Serif 4";font-weight:600;src:url(data:font/woff2;base64,${font}) format("woff2")}
*{margin:0;box-sizing:border-box}
html,body{width:1200px;height:630px;background:#FAFBFC}
body{padding:56px 64px;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1A1F27}
.card{position:relative;height:100%;background:#fff;border:1px solid #C7D5EA;border-radius:4px;padding:56px 72px 48px 112px;
  background-image:repeating-linear-gradient(#fff 0 47px,#C7D5EA 47px 48px);background-position:0 140px;background-repeat:no-repeat;background-size:100% calc(100% - 140px);
  display:flex;flex-direction:column;justify-content:space-between}
.card::before{content:"";position:absolute;top:0;bottom:0;left:84px;width:2px;background:#C4343F}
.mark{font:600 30px/36px "Source Serif 4",serif;color:#1C3A8E;letter-spacing:-0.005em}
h1{font:600 56px/66px "Source Serif 4",serif;letter-spacing:-0.01em;max-width:940px}
p{font-size:28px;line-height:36px;color:#556070}
</style></head><body><div class="card"><div class="mark">Afterword</div><h1>${HEADLINE}</h1><p>Papers for what you’re working on, each week · afterword.fyi</p></div></body></html>`;
}

export async function renderOgImage(out = OUT) {
  const { chromium } = createRequire(import.meta.url)("playwright");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
    await page.setContent(await ogHtml(), { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: out, type: "png" });
  } finally {
    await browser.close();
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  renderOgImage()
    .then((out) => console.log(`[og] → ${path.relative(ROOT, out)}`))
    .catch((err) => {
      console.error("[og] Fatal:", err);
      process.exit(1);
    });
}

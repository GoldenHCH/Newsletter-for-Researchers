import { writeFile, mkdir } from "node:fs/promises";
import { spawn } from "node:child_process";
import { join } from "node:path";

function escapeHtml(s) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function renderInline(text) {
  // Order matters: links first, then bold/italic, then code.
  let out = escapeHtml(text);
  out = out.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    (_, label, href) => `<a href="${href}" target="_blank" rel="noreferrer">${label}</a>`,
  );
  out = out.replace(/`([^`]+)`/g, "<code>$1</code>");
  out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
  return out;
}

function markdownToHtml(md) {
  const lines = md.split(/\r?\n/);
  const html = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      html.push("</ul>");
      inList = false;
    }
  };

  for (const line of lines) {
    if (/^\s*$/.test(line)) {
      closeList();
      continue;
    }
    let m;
    if ((m = line.match(/^###\s+(.*)$/))) {
      closeList();
      html.push(`<h3>${renderInline(m[1])}</h3>`);
    } else if ((m = line.match(/^##\s+(.*)$/))) {
      closeList();
      html.push(`<h2>${renderInline(m[1])}</h2>`);
    } else if ((m = line.match(/^#\s+(.*)$/))) {
      closeList();
      html.push(`<h1>${renderInline(m[1])}</h1>`);
    } else if ((m = line.match(/^[-*]\s+(.*)$/))) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${renderInline(m[1])}</li>`);
    } else {
      closeList();
      html.push(`<p>${renderInline(line)}</p>`);
    }
  }
  closeList();
  return html.join("\n");
}

function renderPaperBadges(papers) {
  if (!papers || papers.length === 0) return "";
  const rows = papers
    .map((p, i) => {
      const sim = (p.similarity ?? 0).toFixed(3);
      const authors = (p.authors ?? []).slice(0, 3).join(", ");
      const more = p.authors && p.authors.length > 3 ? " et al." : "";
      return `
        <li class="paper-row">
          <span class="rank">${i + 1}</span>
          <span class="sim" title="Cosine similarity to your profile">${sim}</span>
          <a class="title" href="${p.link}" target="_blank" rel="noreferrer">${escapeHtml(p.title)}</a>
          <span class="authors">${escapeHtml(authors + more)}</span>
        </li>`;
    })
    .join("");
  return `
    <section class="overview">
      <h2>Ranked matches</h2>
      <ol class="paper-list">${rows}</ol>
    </section>
  `;
}

function buildHtmlDocument({ title, digestMd, papers }) {
  const body = markdownToHtml(digestMd);
  const overview = renderPaperBadges(papers);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  :root {
    color-scheme: light dark;
    --bg: #fafafa;
    --fg: #1a1a1a;
    --muted: #666;
    --accent: #0b5cad;
    --card: #fff;
    --border: #e3e3e3;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --bg: #15171a;
      --fg: #e7e9ec;
      --muted: #9aa1ab;
      --accent: #6fb1ff;
      --card: #1d2025;
      --border: #2a2e35;
    }
  }
  html, body { background: var(--bg); color: var(--fg); }
  body {
    font: 16px/1.55 -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
    max-width: 760px;
    margin: 0 auto;
    padding: 32px 24px 96px;
  }
  h1 { font-size: 1.6rem; margin: 0 0 4px; }
  h2 { font-size: 1.2rem; margin: 32px 0 12px; }
  h3 { font-size: 1.05rem; margin: 24px 0 8px; }
  p { margin: 8px 0; }
  a { color: var(--accent); text-decoration: none; }
  a:hover { text-decoration: underline; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9em; background: var(--card); padding: 2px 4px; border-radius: 4px; }
  header.meta { color: var(--muted); font-size: 0.9rem; margin-bottom: 20px; }
  section.overview { background: var(--card); border: 1px solid var(--border); border-radius: 8px; padding: 12px 16px; margin: 24px 0; }
  section.overview h2 { margin-top: 4px; font-size: 1rem; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); }
  ol.paper-list { list-style: none; padding: 0; margin: 8px 0 0; }
  li.paper-row { display: grid; grid-template-columns: 24px 56px 1fr; column-gap: 10px; row-gap: 2px; padding: 6px 0; border-top: 1px solid var(--border); }
  li.paper-row:first-child { border-top: none; }
  .rank { color: var(--muted); text-align: right; }
  .sim {
    display: inline-block;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    font-size: 0.85rem;
    background: var(--accent);
    color: white;
    border-radius: 4px;
    padding: 2px 6px;
    text-align: center;
  }
  .title { font-weight: 600; }
  .authors { grid-column: 3; color: var(--muted); font-size: 0.85rem; }
  article { background: var(--card); border: 1px solid var(--border); border-radius: 8px; padding: 4px 20px 16px; }
</style>
</head>
<body>
  <h1>${escapeHtml(title)}</h1>
  <header class="meta">Generated ${new Date().toLocaleString()}</header>
  ${overview}
  <article>
    ${body}
  </article>
</body>
</html>
`;
}

function openInBrowser(path) {
  if (process.platform !== "darwin") return;
  try {
    const child = spawn("open", [path], { stdio: "ignore", detached: true });
    child.unref();
  } catch {
    // best-effort
  }
}

export async function renderDigest({
  digestMd,
  papers,
  digestsDir,
  date,
  openOnFinish,
  log = () => {},
}) {
  await mkdir(digestsDir, { recursive: true });
  const stamp = date.toISOString().slice(0, 10);
  const title = `Research Digest — ${stamp}`;
  const mdPath = join(digestsDir, `digest-${stamp}.md`);
  const htmlPath = join(digestsDir, `digest-${stamp}.html`);

  const mdHeader = `# ${title}\n\n*Generated ${date.toLocaleString()}*\n\n`;
  await writeFile(mdPath, mdHeader + digestMd + "\n", "utf8");

  const html = buildHtmlDocument({ title, digestMd, papers });
  await writeFile(htmlPath, html, "utf8");

  log(`  wrote ${mdPath}`);
  log(`  wrote ${htmlPath}`);

  if (openOnFinish) {
    openInBrowser(htmlPath);
    log("  opened in browser");
  }

  return { mdPath, htmlPath };
}

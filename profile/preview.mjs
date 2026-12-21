import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const README_PATH = path.join(ROOT, 'README.md');
const CARDS_DIR = path.join(__dirname, 'cards');
const PORT = Number(process.env.PORT || 4173);

function extractModeHtml(readme, mode) {
  // Replace each <picture>...</picture> with the forced light or dark <img> so both themes
  // can be inspected side-by-side regardless of OS prefers-color-scheme.
  return readme
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<picture>[\s\S]*?<\/picture>/g, (block) => {
      const srcMatch = block.match(
        new RegExp(`prefers-color-scheme:\\s*${mode}\\)[^>]*srcset="([^"]+)"`),
      );
      const altMatch = block.match(/alt="([^"]*)"/);
      const widthMatch = block.match(/width="([^"]*)"/);
      const src = srcMatch ? `/${srcMatch[1]}` : '';
      const alt = altMatch ? altMatch[1] : '';
      const width = widthMatch ? widthMatch[1] : '100%';
      return `<img src="${src}" alt="${alt}" width="${width}" />`;
    });
}

function buildPreviewHtml(readme) {
  const lightHtml = extractModeHtml(readme, 'light');
  const darkHtml = extractModeHtml(readme, 'dark');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>GitHub Profile README Preview — duynguyen-lee</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
      background: #161b22;
      color: #e6edf3;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 20;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 12px 24px;
      background: rgba(13, 17, 23, 0.92);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid #30363d;
    }
    .toolbar h1 {
      margin: 0;
      font-size: 14px;
      font-weight: 600;
      letter-spacing: 0.02em;
    }
    .toolbar .meta {
      font-size: 12px;
      color: #8b949e;
      margin-left: 10px;
      font-weight: 400;
    }
    .controls {
      display: flex;
      gap: 8px;
    }
    .controls button {
      background: #21262d;
      color: #c9d1d9;
      border: 1px solid #30363d;
      border-radius: 6px;
      padding: 6px 12px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
    }
    .controls button.active {
      background: #e1141a;
      border-color: #ff5a5e;
      color: #ffffff;
    }
    .stage {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 32px;
      padding: 28px 20px 64px;
    }
    .pane {
      width: 100%;
      max-width: 896px;
    }
    .pane.hidden {
      display: none;
    }
    .pane-label {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      margin-bottom: 10px;
      color: #8b949e;
    }
    .github-box {
      border-radius: 12px;
      padding: 32px;
      border: 1px solid;
    }
    .github-box.light {
      background: #ffffff;
      border-color: #d0d7de;
      color: #1f2328;
    }
    .github-box.dark {
      background: #0d1117;
      border-color: #30363d;
      color: #e6edf3;
    }
    .markdown-body p {
      margin: 0 0 12px 0;
      line-height: 0;
    }
    .markdown-body p:last-child {
      margin-bottom: 0;
    }
    .markdown-body a {
      text-decoration: none;
      display: inline;
    }
    .markdown-body img {
      max-width: 100%;
      height: auto;
      vertical-align: top;
      border-style: none;
    }
  </style>
</head>
<body>
  <header class="toolbar">
    <h1>duynguyen-lee / README.md <span class="meta">GitHub README width (896px)</span></h1>
    <div class="controls">
      <button id="btn-both" class="active" onclick="setMode('both')">Light &amp; Dark</button>
      <button id="btn-light" onclick="setMode('light')">Light Only</button>
      <button id="btn-dark" onclick="setMode('dark')">Dark Only</button>
      <button onclick="restartAnimations()">Replay Animations</button>
    </div>
  </header>

  <main class="stage">
    <section id="pane-light" class="pane">
      <div class="pane-label"><span>GitHub Light Mode</span><span>#ffffff · 896px</span></div>
      <div class="github-box light markdown-body">${lightHtml}</div>
    </section>

    <section id="pane-dark" class="pane">
      <div class="pane-label"><span>GitHub Dark Mode</span><span>#0d1117 · 896px</span></div>
      <div class="github-box dark markdown-body">${darkHtml}</div>
    </section>
  </main>

  <script>
    function setMode(m) {
      document.getElementById('pane-light').classList.toggle('hidden', m === 'dark');
      document.getElementById('pane-dark').classList.toggle('hidden', m === 'light');
      document.getElementById('btn-both').classList.toggle('active', m === 'both');
      document.getElementById('btn-light').classList.toggle('active', m === 'light');
      document.getElementById('btn-dark').classList.toggle('active', m === 'dark');
    }
    function restartAnimations() {
      const ts = Date.now();
      document.querySelectorAll('.markdown-body img').forEach((img) => {
        const base = img.src.split('?')[0];
        img.src = base + '?t=' + ts;
      });
    }
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  try {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/' || urlPath === '/index.html') {
      const readme = await fs.readFile(README_PATH, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(buildPreviewHtml(readme));
      return;
    }

    if (urlPath.startsWith('/profile/cards/') && urlPath.endsWith('.svg')) {
      const safeName = path.basename(urlPath);
      const filePath = path.join(CARDS_DIR, safeName);
      const svg = await fs.readFile(filePath, 'utf8');
      res.writeHead(200, {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(svg);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  } catch (err) {
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(String(err));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Preview server running at http://127.0.0.1:${PORT}`);
});

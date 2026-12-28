// language: JavaScript, file: scripts/refresh-gitskins.mjs, runtime: Node 20+ (ESM, sem dependências)
// Baixa os SVGs ao vivo do template pixel-studio, remove o overlay de preview e grava só o que mudou.
// Uso: node scripts/refresh-gitskins.mjs [--user danrleyof] [--dry]
import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const USER = arg('user', 'danrleyof');
const DRY = args.includes('--dry');
const BASE = 'https://www.gitskins.com';
const OUT = 'assets/pixel-studio';

// Mesma ordem dos 4 cards linkados no README.md. Se mudar os repos do README, mude aqui também.
const CARDS = ['pac22-browser', 'Cloud-Fragment', 'CloudHD', 'p1e'];

const jobs = [];
for (const mode of ['dark', 'light']) {
  jobs.push([`pixel-room-${mode}.svg`, `/api/section/pixel-room?username=${USER}&mode=${mode}`]);
  jobs.push([`studio-about-${mode}.svg`, `/api/section/studio-about?username=${USER}&mode=${mode}`]);
  jobs.push([`pixel-hud-${mode}.svg`, `/api/section/pixel-hud?username=${USER}&mode=${mode}`]);
  jobs.push([`pixel-header-title-${mode}.svg`, `/api/section/pixel-header?username=${USER}&title=%3E+Projects&mode=${mode}`]);
  jobs.push([`studio-log-${mode}.svg`, `/api/section/studio-log?username=${USER}&mode=${mode}`]);
  CARDS.forEach((repo, i) => {
    jobs.push([`pixel-card-i${i}-${repo}-${mode}.svg`, `/api/section/pixel-card?username=${USER}&i=${i}&r=${encodeURIComponent(repo)}&mode=${mode}`]);
  });
}

/** Remove um elemento <g> balanceado começando em `start`. */
function cutGroup(s, start) {
  let depth = 0;
  const re = /<g\b[^>]*>|<\/g>/g;
  re.lastIndex = start;
  let m;
  while ((m = re.exec(s))) {
    depth += m[0].startsWith('</') ? -1 : 1;
    if (depth === 0) return s.slice(0, start) + s.slice(re.lastIndex);
  }
  throw new Error('g desbalanceado ao remover o overlay de preview');
}

/** Remove o overlay "Pro preview" e a assinatura gitskins.com, mantendo o desenho intacto. */
function stripPreview(svg) {
  let s = svg;
  for (let guard = 0; guard < 10; guard++) {
    const g = s.search(/<g aria-label="(?:Pro preview|GitSkins preview)[^"]*"/);
    if (g < 0) break;
    s = cutGroup(s, g);
  }
  s = s.replace(/<text\b[^>]*>\s*gitskins\.com\s*<\/text>/g, '');
  s = s.replace(/<g[^>]*aria-label="[^"]*(?:preview|unlock)[^"]*"[^>]*>[\s\S]*?<\/g>/g, '');
  if (/gitskins/i.test(s)) {
    const hit = s.match(/.{0,60}gitskins.{0,60}/i);
    throw new Error(`marca d'água sobrou após a remoção: ${hit[0]}`);
  }
  return s;
}

async function fetchSvg(path) {
  let lastErr;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(BASE + path, {
        headers: { 'user-agent': 'gitskins-refresh-action', accept: 'image/svg+xml' },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const ct = res.headers.get('content-type') || '';
      if (!ct.startsWith('image/svg+xml')) throw new Error(`content-type inesperado: ${ct}`);
      const body = await res.text();
      if (!body.includes('<svg')) throw new Error('resposta não é SVG');
      return body;
    } catch (err) {
      lastErr = err;
      if (attempt < 2) await new Promise((r) => setTimeout(r, 1500));
    }
  }
  throw lastErr;
}

let ok = 0;
const changed = [];
const failed = [];
for (const [file, path] of jobs) {
  try {
    const live = stripPreview(await fetchSvg(path));
    ok++;
    const dest = resolve(OUT, file);
    let prev = null;
    try { prev = await readFile(dest, 'utf8'); } catch {}
    if (prev !== live) {
      changed.push(file);
      if (!DRY) {
        await mkdir(dirname(dest), { recursive: true });
        await writeFile(dest, live);
      }
    }
  } catch (err) {
    failed.push(`${file}: ${err.message}`);
  }
}

console.log(`${ok}/${jobs.length} assets ok, ${changed.length} mudaram${DRY ? ' (dry run)' : ''}`);
for (const f of changed) console.log(`  atualizado ${f}`);
for (const f of failed) console.warn(`  FALHOU ${f}`);
// Falha dura só se nada foi baixado; falha parcial mantém o job verde e avisa no log.
if (ok === 0) process.exitCode = 1;

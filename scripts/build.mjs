// Packs the whole game (code, Three.js, styles, fonts) into one HTML file that runs from a double-click.
import { build, transform } from 'esbuild';
import { readdirSync, readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url), path = (p) => new URL(p, root), read = (p) => readFileSync(path(p), 'utf8');
const js = (await build({ entryPoints: [fileURLToPath(path('src/main.js'))], bundle: true, minify: true, format: 'iife', target: ['chrome110', 'safari16.4', 'firefox115'], legalComments: 'inline', write: false, charset: 'utf8' })).outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const page = read('index.html');
const faces = page.match(/@font-face[^}]+}/g).map((f) => f.replace(/url\(([^)]+)\)/, (_, p) => `url(data:font/woff2;base64,${readFileSync(path(p)).toString('base64')})`)).join('\n');
const css = (await transform(`${faces}\n${read('src/ui/style.css')}`, { loader: 'css', minify: true, target: ['chrome110', 'safari16.4', 'firefox115'] })).code;
let body = page.match(/<canvas[\s\S]*?(?=<script type="module")/)[0].trim();

// Textures and recordings travel inside the page.
const assets = ['tex', 'audio'].flatMap((d) => readdirSync(path(`assets/${d}/`)).filter((f) => !f.startsWith('.')).map((f) => `<script type="text/plain" id="asset:${d}/${f}">${readFileSync(path(`assets/${d}/${f}`)).toString('base64')}</script>`)).join('\n');
const icon = `<link rel="icon" type="image/svg+xml" href="data:image/svg+xml;base64,${readFileSync(path('assets/icon/icon.svg')).toString('base64')}">\n<link rel="apple-touch-icon" href="data:image/png;base64,${readFileSync(path('assets/icon/apple-touch-icon.png')).toString('base64')}">\n<meta name="theme-color" content="#090b0f">\n<meta name="apple-mobile-web-app-capable" content="yes">\n<meta name="apple-mobile-web-app-title" content="Underground">`;
const inner = `<title>Underground</title>\n${icon}\n<style>${css}</style>`;
body += '\n' + assets;
mkdirSync(path('dist/'), { recursive: true });
writeFileSync(path('dist/underground.html'), `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">\n${inner}\n</head>\n<body>\n${body}\n<script>${js}</script>\n</body>\n</html>\n`);
writeFileSync(path('dist/page.html'), read('dist/underground.html').replace(', viewport-fit=cover', ''));
writeFileSync(path('dist/index.html'), read('dist/underground.html')); // served at the site root
for (const f of ['icon.svg', 'apple-touch-icon.png']) writeFileSync(path(`dist/${f === 'icon.svg' ? 'favicon.svg' : f}`), readFileSync(path(`assets/icon/${f}`))); // for anything that asks the server directly
writeFileSync(path('dist/autoplay.html'), read('dist/underground.html').replace('</body>', () => `<script>${read('scripts/autoplay.js')}</script>\n</body>`));
for (const f of ['underground.html', 'page.html', 'autoplay.html']) console.log(`dist/${f}`, (statSync(path(`dist/${f}`)).size / 1024).toFixed(0) + ' KB');

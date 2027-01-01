// Rehace las imágenes de la marca, de la ficha y de los README con el panel tal como está en src/.
// Uso: npm run images. Necesita Chrome; si no está en su sitio de siempre, su ruta va en CHROME_PATH.
// Trabaja en dist/images, y solo copia el resultado a docs/ si han salido todas.
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PINK, TONES, TONES_DARK, WINE, pelusa, pelusaSmall } from '../src/pelusa.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const at = (...p) => resolve(root, ...p);
const work = at('dist/images');
const chrome =
  process.env.CHROME_PATH ??
  ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find((p) => existsSync(p));
if (!chrome) throw new Error('No encuentro Chrome: pon su ruta en CHROME_PATH.');
const PORT = 9247;

// El icono de Community va a sangre, sin radio, para que no se sumen dos si Figma redondea el suyo. La marca con radio, en
// lo demás: se usa pequeña, así que lleva el dibujo sencillo.
const svg = (box, body) => `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="${box}">${body}</svg>\n`;
writeFileSync(at('docs/listing/icon.svg'), svg('22 14 360 360', `<rect x="22" y="14" width="360" height="360" fill="${PINK}"/>${pelusa()}`));
writeFileSync(at('docs/listing/mark.svg'), svg('32 42 336 336', `<rect x="32" y="42" width="336" height="336" rx="72" fill="${PINK}"/>${pelusaSmall()}`));

// Los tres pasos de los README: SVG animados, que GitHub mueve también dentro de una imagen. Llevan su propio fondo, para
// que se vean con el tema claro y con el oscuro. Van de tres en fila y sin tabla, porque GitHub les pone borde: el hueco entre
// ellos está dentro de cada imagen, repartido para que la primera y la última lleguen al borde.
const MOVES = {
  searching: '.pupila{animation:m 3.2s infinite ease-in-out}@keyframes m{0%,20%,to{transform:none}35%,55%{transform:translateX(-13px)}75%{transform:translate(-4px,5px)}}',
  caught: '.bola{animation:m 2.4s infinite linear}@keyframes m{0%,70%,to{transform:none}74%,82%,90%{transform:translateX(-5px)}78%,86%,94%{transform:translateX(5px)}}',
  happy: '.bola{transform-origin:200px 330px;animation:m 2.4s infinite ease-in-out}@keyframes m{0%,50%,to{transform:none}60%{transform:scale(1.05,.94)}75%{transform:translateY(-22px) scale(.98,1.03)}90%{transform:scale(1.03,.97)}}',
};
for (const [i, [mood, css]] of Object.entries(MOVES).entries()) {
  const dark = mood === 'caught';
  const drawing = pelusa({ mood, detail: 0.7, tones: dark ? TONES_DARK : TONES, seed: dark ? 8 : 11 });
  writeFileSync(
    at(`docs/readme/pelusa-${mood}.svg`),
    `<svg xmlns="http://www.w3.org/2000/svg" width="494" height="360" viewBox="${-80 - 8 * i} 0 576 420"><style>@media (prefers-reduced-motion:no-preference){${css}}</style><rect x="-80" width="560" height="420" rx="34" fill="${dark ? WINE : PINK}"/><g class="bola">${drawing}</g></svg>\n`,
  );
}

// Carpeta de trabajo: el panel con datos simulados, las fuentes y la marca como script.
const run = (cmd, args) => new Promise((done, fail) => spawn(cmd, args, { stdio: 'ignore' }).on('error', fail).on('exit', done));
await run(process.execPath, [at('scripts/build.mjs'), '--prod']);
mkdirSync(work, { recursive: true });
const ui = readFileSync(at('dist/ui.html'), 'utf8');
const end = ui.lastIndexOf('</body>');
writeFileSync(resolve(work, 'harness.html'), `${ui.slice(0, end)}<script src="standalone.js"></script><script src="mock.js"></script>${ui.slice(end)}`);
await build({ entryPoints: [at('src/pelusa.ts')], bundle: true, format: 'iife', globalName: 'Brand', outfile: resolve(work, 'brand.js'), logLevel: 'warning' });
for (const f of ['dist/standalone.js', 'docs/listing/icon.svg', ...['mock.js', 'frame.html', 'readme.html', 'icon.html', 'listing.html', 'banner.html', 'button.html'].map((f) => `docs/listing/source/${f}`), ...['BricolageGrotesque-Variable.woff2', 'Geist-Variable.woff2'].map((f) => `docs/site/fonts/${f}`)]) {
  copyFileSync(at(f), resolve(work, f.split('/').at(-1)));
}

const PANEL = [880, 1400]; // El doble de 440 × 700, con el zoom de frame.html.
const README = {
  findings: 'view=results',
  components: 'view=results&by=component',
  impact: 'view=results&by=impact',
  contrast: 'view=results&open=contrast&focus=contrast&choose=Tag',
  slots: 'view=results&open=slots&focus=slots',
  settings: 'view=settings',
  report: 'view=report',
};
const BUTTON = { en: 832, es: 964 }; // Ancho del botón, según lo que ocupa el texto. Va ya al doble: con 64 px de alto, Chrome se cuelga.
const LISTING = {
  'results-overview': 'view=results',
  'results-slots': 'view=results&open=slots&focus=slots',
  'results-fix': 'view=results&open=color&focus=color&choose=Badge',
  'results-contrast': 'view=results&open=contrast&focus=contrast&choose=Tag',
  report: 'view=report',
};
const panels = [
  ...['en', 'es'].flatMap((lang) => Object.entries(README).map(([name, query]) => ({ name: `raw-${lang}-${name}`, size: PANEL, url: `frame.html?lang=${lang}&${query}` }))),
  ...Object.entries(LISTING).map(([name, query]) => ({ name, size: PANEL, url: `frame.html?lang=en&${query}` })),
];
const images = [
  ...['en', 'es'].flatMap((lang) => [
    ...Object.keys(README).map((name) => ({ name: `${lang}-${name}`, size: name === 'impact' ? [1224, 560] : [612, 720], scale: 1.5, url: `readme.html?piece=${name}&lang=${lang}`, to: `docs/readme/${lang}/${name}.png` })),
    { name: `${lang}-fixes`, size: [1280, 400], scale: 2, url: `readme.html?piece=fixes&lang=${lang}`, to: `docs/readme/${lang}/fixes.png` },
    { name: `${lang}-banner`, size: [1280, 640], scale: 2, url: `banner.html?lang=${lang}`, to: `docs/readme/${lang}/banner.png` },
    { name: `${lang}-button`, size: [BUTTON[lang], 128], url: `button.html?lang=${lang}`, to: `docs/readme/${lang}/button.png` },
  ]),
  ...[1, 2, 3, 4, 5].map((n) => ({ name: `slide-${n}`, size: [1920, 1080], url: `listing.html?slide=${n}`, to: `docs/listing/slide-${n}.png` })),
  ...[128, 1024].map((n) => ({ name: `icon-${n}`, size: [n, n], url: `icon.html?size=${n}`, to: `docs/listing/icon-${n}.png` })),
];

/** De tres en tres, cada uno con su perfil, para no chocar con el Chrome abierto ni ocupar el equipo entero. */
async function capture(jobs) {
  const queue = [...jobs];
  await Promise.all(
    [0, 1, 2].map(async (slot) => {
      for (let job; (job = queue.shift()); ) {
        const file = resolve(work, `${job.name}.png`);
        rmSync(file, { force: true });
        const args = ['--headless=new', '--hide-scrollbars', '--default-background-color=00000000', `--user-data-dir=${resolve(work, `chrome-${slot}`)}`];
        args.push(`--force-device-scale-factor=${job.scale ?? 1}`, `--window-size=${job.size}`, '--virtual-time-budget=5000', `--screenshot=${file}`);
        await run(chrome, [...args, `http://127.0.0.1:${PORT}/${job.url}`]);
        if (!existsSync(file)) throw new Error(`No ha salido ${job.name}.png`);
        const png = readFileSync(file);
        const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
        const expected = job.size.map((v) => v * (job.scale ?? 1));
        if (width !== expected[0] || height !== expected[1]) throw new Error(`${job.name}.png mide ${width} × ${height}, y se esperaba ${expected.join(' × ')}`);
      }
    }),
  );
}

const server = spawn(process.execPath, [at('docs/listing/source/serve.mjs'), work, String(PORT)], { stdio: 'ignore' });
try {
  for (let i = 0; i < 40 && !(await fetch(`http://127.0.0.1:${PORT}/brand.js`).then((r) => r.ok, () => false)); i++) await new Promise((r) => setTimeout(r, 100));
  await capture(panels);
  await capture(images);
} finally {
  server.kill();
}
for (const { name, to } of images) copyFileSync(resolve(work, `${name}.png`), at(to));
console.log(`Listo: icon.svg, mark.svg y ${images.length} imágenes en docs/listing y docs/readme`);

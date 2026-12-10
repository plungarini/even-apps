#!/usr/bin/env node
// Renders an app's Dashboard widget in the real Even Hub simulator and saves the glasses frames as PNGs.
// Method and gotchas: docs/widget-simulator-testing.md.
//
// Run from the app folder:   node ../../scripts/widget-sim.mjs [responses.json] [--only 0,2] [--out .docs/reports/widget]
//
// responses.json is an array of { "name": "...", "response": { ...same shape as defaultData.response } }.
// Without it, the manifest's defaultData and widget/fixture.json (if present) are rendered.
// It reads public/widget/layout.json and manifest.json fresh on every run, so edit, rerun, look.
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdirSync, mkdtempSync, readFileSync, existsSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

// On Windows each simulator launch opens windows that take the focus. Run this whole script again on
// a hidden desktop (scripts/hidden-desktop.ps1) so nothing appears. `--visible` keeps the windows.
if (process.platform === 'win32' && !process.env.SIM_HIDDEN && !process.argv.includes('--visible')) {
	const helper = fileURLToPath(new URL('./hidden-desktop.ps1', import.meta.url));
	const command = [process.execPath, ...process.argv.slice(1)].map((a) => `"${a}"`).join(' ');
	const run = spawnSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', helper], {
		stdio: 'inherit',
		env: { ...process.env, SIM_HIDDEN: '1', HIDDEN_CMD: command },
	});
	process.exit(run.status ?? 1);
}

const args = process.argv.slice(2).filter((a) => a !== '--visible');
const option = (name, fallback) => {
	const i = args.indexOf(`--${name}`);
	return i >= 0 ? args.splice(i, 2)[1] : fallback;
};
const only = option('only', '');
const out = option('out', '.docs/reports/widget');
const file = args[0];
const app = process.cwd();
const require = createRequire(path.join(app, 'package.json'));
const read = (p) => JSON.parse(readFileSync(path.join(app, p), 'utf8'));

const manifest = read('public/widget/manifest.json');
const layout = read(`public/widget/${manifest.layout}`);
let responses = [{ name: 'defaultData', response: manifest.defaultData.response }];
if (existsSync(path.join(app, 'public/widget/fixture.json'))) responses.push({ name: 'fixture', response: read('public/widget/fixture.json').response });
if (file) responses = JSON.parse(readFileSync(path.resolve(file), 'utf8'));

// Resolve each container's text or image from the response the way the phone does: bindings, then data.<field>.
const values = (response) => {
	const data = Object.fromEntries(Object.entries(manifest.data.responseMap).map(([key, p]) => [key, response[p.replace(/^\$\./, '')]]));
	return Object.fromEntries(Object.entries(manifest.bindings).map(([name, b]) => [name, data[b.from.replace('data.', '')]]));
};
const scenarios = responses.map((r) => ({ name: r.name, values: values(r.response) }));

// The page is what the SDK would run in the Even app: real containers, then the image data.
const pageSource = `
import { CreateStartUpPageContainer, ImageContainerProperty, ImageRawDataUpdate, TextContainerProperty, waitForEvenAppBridge } from '@evenrealities/even_hub_sdk';
const q = new URLSearchParams(location.search);
const { layout, scenarios } = await (await fetch('/scenario.json')).json();
const view = layout[q.get('view')];
const values = scenarios[Number(q.get('i'))].values;
const bridge = await waitForEvenAppBridge();
const texts = view.textObject.map((b, n) => new TextContainerProperty({ ...b, content: values[b.containerName] ?? '', isEventCapture: n === 0 ? 1 : 0 }));
const images = view.imageObject.map((b) => new ImageContainerProperty(b));
console.log('[sw] startup', await bridge.createStartUpPageContainer(new CreateStartUpPageContainer({ containerTotalNum: texts.length + images.length, textObject: texts, imageObject: images })));
for (const b of view.imageObject) console.log('[sw] image', b.containerName, await bridge.updateImageRawData(new ImageRawDataUpdate({ containerID: b.containerID, containerName: b.containerName, imageData: values[b.containerName] })));
console.log('[sw] ready');
`;
const work = mkdtempSync(path.join(tmpdir(), 'widget-sim-'));
writeFileSync(path.join(work, 'page.js'), pageSource);
const { buildSync } = require('esbuild');
buildSync({ entryPoints: [path.join(work, 'page.js')], bundle: true, format: 'esm', outfile: path.join(work, 'bundle.js'), nodePaths: [path.join(app, 'node_modules')], logLevel: 'warning' });

const html = '<!doctype html><meta charset=utf8><body style="background:#000"><script type="module" src="/bundle.js"></script>';
const server = createServer((req, res) => {
	const p = (req.url ?? '/').split('?')[0];
	if (p === '/scenario.json') res.setHeader('content-type', 'application/json').end(JSON.stringify({ layout, scenarios }));
	else if (p === '/bundle.js') res.setHeader('content-type', 'text/javascript').end(readFileSync(path.join(work, 'bundle.js')));
	else res.setHeader('content-type', 'text/html').end(html);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const base = `http://127.0.0.1:${server.address().port}`;
const binary = require.resolve(`@evenrealities/sim-${process.platform}-${process.arch}/bin/evenhub-simulator${process.platform === 'win32' ? '.exe' : ''}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(path.join(app, out), { recursive: true });

let port = 9900;
const picks = only ? only.split(',').map(Number) : scenarios.map((_, i) => i);
for (const i of picks) {
	for (const view of ['card', 'expanded']) {
		const p = port++;
		const child = spawn(binary, [`${base}/?view=${view}&i=${i}`, '--automation-port', String(p)], { stdio: 'ignore' });
		const api = `http://127.0.0.1:${p}/api`;
		const logs = [];
		let seen = 0;
		try {
			for (let t = 0; t < 60 && !logs.some((l) => l.includes('[sw] ready')); t++) {
				await sleep(500);
				try {
					const { entries } = await (await fetch(`${api}/console?since_id=${seen}`)).json();
					for (const e of entries) {
						seen = Math.max(seen, e.id);
						if (e.message.includes('[sw]') || /error/i.test(e.level ?? '')) logs.push(`${e.level} ${e.message}`);
					}
				} catch {
					// control plane not up yet
				}
			}
			await sleep(1200);
			const png = Buffer.from(await (await fetch(`${api}/screenshot/glasses`)).arrayBuffer());
			writeFileSync(path.join(app, out, `${i}-${scenarios[i].name.replace(/\W+/g, '-')}-${view}.png`), png);
			console.log(`${i} ${view} ${scenarios[i].name}: ${logs.filter((l) => !l.includes('success') && !l.includes('startup 0') && !l.includes('ready')).join('; ') || 'ok'}`);
		} finally {
			child.kill();
		}
	}
}
server.close();

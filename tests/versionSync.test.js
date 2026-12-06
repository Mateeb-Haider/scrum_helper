import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildAll } from '../build.js';
import { normalizeVersion, syncVersion } from '../scripts/sync-version.js';

const REPO_ROOT = resolve('.');
const tempDirs = [];

function makeTempProject({ manifestVersion = '1.0.0', popupVersion = '1.0.0', packageVersion = '2.9.0' } = {}) {
	const dir = mkdtempSync(join(tmpdir(), 'scrum-helper-ver-'));
	tempDirs.push(dir);

	cpSync(join(REPO_ROOT, 'src'), join(dir, 'src'), { recursive: true });
	writeFileSync(
		join(dir, 'package.json'),
		JSON.stringify({ name: 'scrum-helper', version: packageVersion }, null, 2),
		'utf8',
	);
	writeFileSync(
		join(dir, 'package-lock.json'),
		JSON.stringify(
			{
				name: 'scrum-helper',
				version: manifestVersion,
				lockfileVersion: 3,
				packages: { '': { name: 'scrum-helper', version: manifestVersion } },
			},
			null,
			2,
		),
		'utf8',
	);

	for (const browserName of ['chrome', 'firefox', 'opera']) {
		const manifestPath = join(dir, 'src', 'manifests', `${browserName}.json`);
		const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
		manifest.version = manifestVersion;
		writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
	}

	const popupPath = join(dir, 'src', 'popup.html');
	const popupHtml = readFileSync(popupPath, 'utf8').replace(
		/(<span\b[^>]*\bid=["']appVersion["'][^>]*>)v[^<]*(<\/span>)/,
		`$1v${popupVersion}$2`,
	);
	writeFileSync(popupPath, popupHtml, 'utf8');

	return dir;
}

afterEach(() => {
	while (tempDirs.length > 0) {
		rmSync(tempDirs.pop(), { recursive: true, force: true });
	}
	document.body.innerHTML = '';
	vi.restoreAllMocks();
});

describe('Extension version synchronization', () => {
	it('keeps package.json, package-lock.json, browser manifests, popup footer, and latest CHANGELOG entry in sync', () => {
		const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
		const lock = JSON.parse(readFileSync(join(REPO_ROOT, 'package-lock.json'), 'utf8'));
		const popupHtml = readFileSync(join(REPO_ROOT, 'src', 'popup.html'), 'utf8');
		const changelog = readFileSync(join(REPO_ROOT, 'CHANGELOG.md'), 'utf8');

		expect(lock.version).toBe(pkg.version);
		expect(lock.packages[''].version).toBe(pkg.version);

		for (const browserName of ['chrome', 'firefox', 'opera']) {
			const manifest = JSON.parse(readFileSync(join(REPO_ROOT, 'src', 'manifests', `${browserName}.json`), 'utf8'));
			expect(manifest.version).toBe(pkg.version);
		}

		const footerMatch = popupHtml.match(/<span\b[^>]*\bid=["']appVersion["'][^>]*>v([^<]+)<\/span>/);
		expect(footerMatch?.[1]).toBe(pkg.version);

		const changelogMatch = changelog.match(/^## v(\d+\.\d+\.\d+)\b/m);
		expect(changelogMatch?.[1]).toBe(pkg.version);
	});

	it('stamps package.json version into built manifests and popup.html across all targets', () => {
		const tempRoot = makeTempProject({ packageVersion: '2.9.0', manifestVersion: '2.1.4', popupVersion: '2.1.5' });
		buildAll(tempRoot);

		for (const target of ['chrome', 'firefox', 'opera']) {
			const builtManifest = JSON.parse(readFileSync(join(tempRoot, 'dist', target, 'manifest.json'), 'utf8'));
			expect(builtManifest.version).toBe('2.9.0');
		}

		for (const target of ['chrome', 'firefox', 'opera', 'tauri']) {
			const builtPopup = readFileSync(join(tempRoot, 'dist', target, 'popup.html'), 'utf8');
			expect(builtPopup).toContain('id="appVersion"');
			expect(builtPopup).toMatch(/<span\b[^>]*\bid=["']appVersion["'][^>]*>v2\.9\.0<\/span>/);
		}
	});

	it('syncVersion updates package, lockfile, manifests, and popup.html together and validates input', () => {
		const tempRoot = makeTempProject({ packageVersion: '2.1.4', manifestVersion: '2.1.4', popupVersion: '2.1.5' });
		expect(syncVersion('v3.0.1', tempRoot)).toBe('3.0.1');

		expect(JSON.parse(readFileSync(join(tempRoot, 'package.json'), 'utf8')).version).toBe('3.0.1');
		const lock = JSON.parse(readFileSync(join(tempRoot, 'package-lock.json'), 'utf8'));
		expect(lock.version).toBe('3.0.1');
		expect(lock.packages[''].version).toBe('3.0.1');

		for (const browserName of ['chrome', 'firefox', 'opera']) {
			const manifest = JSON.parse(readFileSync(join(tempRoot, 'src', 'manifests', `${browserName}.json`), 'utf8'));
			expect(manifest.version).toBe('3.0.1');
		}

		const popupHtml = readFileSync(join(tempRoot, 'src', 'popup.html'), 'utf8');
		expect(popupHtml).toMatch(/<span\b[^>]*\bid=["']appVersion["'][^>]*>v3\.0\.1<\/span>/);

		expect(() => normalizeVersion('2.1')).toThrow(/Invalid version/);
	});

	it('syncPopupVersion reads installed manifest version and preserves HTML fallback in Tauri', async () => {
		document.body.innerHTML = '<span id="appVersion">v2.1.6</span>';
		vi.spyOn(browser.storage.local, 'get').mockImplementation(() => new Promise(() => {}));
		const addListenerSpy = vi.spyOn(document, 'addEventListener').mockImplementation(() => {});

		let syncPopupVersion;
		try {
			({ syncPopupVersion } = await import('../src/scripts/popup.js'));
		} finally {
			addListenerSpy.mockRestore();
		}

		// Browser extension runtime: reads manifest version
		browser.runtime.getManifest = vi.fn(() => ({ version: '2.9.9' }));
		syncPopupVersion();
		expect(document.getElementById('appVersion').textContent).toBe('v2.9.9');

		// Tauri / missing runtime.getManifest: preserves build-injected footer version
		delete browser.runtime.getManifest;
		document.getElementById('appVersion').textContent = 'v2.1.6';
		syncPopupVersion();
		expect(document.getElementById('appVersion').textContent).toBe('v2.1.6');
	});
});

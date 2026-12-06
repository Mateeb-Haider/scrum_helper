const fs = require('node:fs');
const path = require('node:path');

// Helper: copy directory recursively (ignore manifests folder)
function copyDir(src, dest) {
	if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
	const entries = fs.readdirSync(src, { withFileTypes: true });
	for (const entry of entries) {
		if (entry.name === 'manifests') continue; // Don't copy the manifests folder itself

		const srcPath = path.join(src, entry.name);
		const destPath = path.join(dest, entry.name);
		if (entry.isDirectory()) {
			copyDir(srcPath, destPath);
		} else {
			fs.copyFileSync(srcPath, destPath);
		}
	}
}

/**
 * Writes a browser manifest into `destPath` with `version` synchronized from package.json.
 * @param {string} srcPath - Source manifest path.
 * @param {string} destPath - Destination manifest path.
 * @param {string} version - Canonical release version (`X.Y.Z`).
 */
function writeVersionedManifest(srcPath, destPath, version) {
	const manifest = JSON.parse(fs.readFileSync(srcPath, 'utf8'));
	manifest.version = version;
	fs.writeFileSync(destPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

/**
 * Updates the popup footer version badge in `popupPath` to match `version`.
 * @param {string} popupPath - Path to popup.html inside a build target.
 * @param {string} version - Canonical release version (`X.Y.Z`).
 */
function injectPopupVersion(popupPath, version) {
	const html = fs.readFileSync(popupPath, 'utf8');
	const pattern = /(<span\b[^>]*\bid=["']appVersion["'][^>]*>)v[^<]*(<\/span>)/;
	if (!pattern.test(html)) {
		throw new Error(`Could not locate #appVersion span in ${popupPath}`);
	}
	fs.writeFileSync(popupPath, html.replace(pattern, `$1v${version}$2`), 'utf8');
}

function buildAll(rootDir = __dirname) {
	const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
	const version = String(pkg.version || '').trim();
	if (!/^\d+\.\d+\.\d+$/.test(version)) {
		throw new Error(`Invalid package.json version "${version}". Expected X.Y.Z.`);
	}

	const srcDir = path.join(rootDir, 'src');
	const distDir = path.join(rootDir, 'dist');
	const targets = ['chrome', 'firefox', 'opera', 'tauri'];

	console.log(`Building cross-browser extensions and Tauri web app (v${version})...`);

	// 1. Clean and prepare dist folders
	if (fs.existsSync(distDir)) fs.rmSync(distDir, { recursive: true, force: true });
	for (const target of targets) {
		fs.mkdirSync(path.join(distDir, target), { recursive: true });
	}

	// 2. Copy source code and stamp popup version across all targets
	console.log('Copying source files...');
	for (const target of targets) {
		const targetDir = path.join(distDir, target);
		copyDir(srcDir, targetDir);
		injectPopupVersion(path.join(targetDir, 'popup.html'), version);
	}

	// 3. Inject browser-specific manifests with the canonical version
	console.log('Injecting browser-specific manifests...');
	for (const browserTarget of ['chrome', 'firefox', 'opera']) {
		writeVersionedManifest(
			path.join(srcDir, 'manifests', `${browserTarget}.json`),
			path.join(distDir, browserTarget, 'manifest.json'),
			version,
		);
	}

	console.log('Build complete!');
	console.log('=> Chrome version ready in : dist/chrome');
	console.log('=> Firefox version ready in: dist/firefox');
	console.log('=> Opera version ready in   : dist/opera');
	console.log('=> Tauri version ready in   : dist/tauri');
}

if (require.main === module) {
	buildAll();
}

module.exports = {
	buildAll,
	copyDir,
	injectPopupVersion,
	writeVersionedManifest,
};

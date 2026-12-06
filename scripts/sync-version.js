const fs = require('node:fs');
const path = require('node:path');

const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;
const MANIFEST_FILES = [
	path.join('src', 'manifests', 'chrome.json'),
	path.join('src', 'manifests', 'firefox.json'),
	path.join('src', 'manifests', 'opera.json'),
];

/**
 * Normalizes and validates a `X.Y.Z` release version string (optionally prefixed with `v`).
 * @param {string} rawVersion - Version string such as `2.1.6` or `v2.1.6`.
 * @returns {string} Normalized `X.Y.Z` version string.
 */
function normalizeVersion(rawVersion) {
	const normalized = String(rawVersion || '')
		.trim()
		.replace(/^v/i, '');
	if (!VERSION_PATTERN.test(normalized)) {
		throw new Error(`Invalid version "${rawVersion}". Expected X.Y.Z (for example, 2.1.6).`);
	}
	return normalized;
}

function updateJsonVersion(filePath, version, { includeRootPackage = false } = {}) {
	const raw = fs.readFileSync(filePath, 'utf8');
	let updated = raw.replace(/"version":\s*"[^"]+"/, `"version": "${version}"`);
	if (updated === raw && !raw.includes(`"version": "${version}"`)) {
		throw new Error(`Could not locate "version" field in ${filePath}`);
	}

	if (includeRootPackage) {
		updated = updated.replace(
			/("packages":\s*\{\s*"":\s*\{[\s\S]*?"version":\s*)"[^"]+"/,
			`$1"${version}"`,
		);
	}

	fs.writeFileSync(filePath, updated, 'utf8');
}

function updatePopupVersion(filePath, version) {
	const raw = fs.readFileSync(filePath, 'utf8');
	const pattern = /(<span\b[^>]*\bid=["']appVersion["'][^>]*>)v[^<]*(<\/span>)/;
	if (!pattern.test(raw)) {
		throw new Error(`Could not locate #appVersion span in ${filePath}`);
	}
	const updated = raw.replace(pattern, `$1v${version}$2`);
	fs.writeFileSync(filePath, updated, 'utf8');
}

/**
 * Synchronizes package, lockfile, browser manifests, and popup footer to the given version.
 * @param {string} rawVersion - Target version (`X.Y.Z` or `vX.Y.Z`).
 * @param {string} [rootDir] - Repository root directory.
 * @returns {string} Normalized version applied to all files.
 */
function syncVersion(rawVersion, rootDir = path.resolve(__dirname, '..')) {
	const pkgPath = path.join(rootDir, 'package.json');
	const targetVersion = normalizeVersion(
		rawVersion || JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version,
	);

	updateJsonVersion(pkgPath, targetVersion);

	const lockPath = path.join(rootDir, 'package-lock.json');
	if (fs.existsSync(lockPath)) {
		updateJsonVersion(lockPath, targetVersion, { includeRootPackage: true });
	}

	for (const relPath of MANIFEST_FILES) {
		updateJsonVersion(path.join(rootDir, relPath), targetVersion);
	}

	updatePopupVersion(path.join(rootDir, 'src', 'popup.html'), targetVersion);
	return targetVersion;
}

if (require.main === module) {
	const version = syncVersion(process.argv[2]);
	console.log(`Synchronized extension version to v${version}`);
}

module.exports = {
	normalizeVersion,
	syncVersion,
};

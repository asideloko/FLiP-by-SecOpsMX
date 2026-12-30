import fs from 'node:fs';
import path from 'node:path';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const gradle = read('android/app/build.gradle.kts');
const pkg = JSON.parse(read('web/package.json'));
const lock = JSON.parse(read('web/package-lock.json'));
const main = read('web/src/main.js');
const fdroid = read('fdroid/metadata/com.secopsmx.flip.yml');
const version = gradle.match(/versionName\s*=\s*"([^"]+)"/)?.[1];
const code = gradle.match(/versionCode\s*=\s*(\d+)/)?.[1];
const failures = [];
if (!version || !code) failures.push('No se pudo leer versionName/versionCode de Gradle.');
if (pkg.version !== version) failures.push(`web/package.json=${pkg.version}; Android=${version}.`);
if (lock.version !== version || lock.packages?.['']?.version !== version) failures.push('package-lock.json no coincide con la versión Android.');
if (!main.includes(`FLiP · Versión ${version}`)) failures.push('El pie legal de la interfaz no coincide con versionName.');
if (!fdroid.includes(`CurrentVersion: ${version}`) || !fdroid.includes(`CurrentVersionCode: ${code}`)) failures.push('Los metadatos F-Droid no coinciden con Gradle.');
if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log(`Metadatos coherentes: FLiP ${version} (versionCode ${code}).`);

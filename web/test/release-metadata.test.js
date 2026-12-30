import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('Android, web, legal UI and F-Droid release metadata are synchronized', () => {
  const output = execFileSync(process.execPath, ['scripts/check-release-metadata.mjs'], {
    cwd: root,
    encoding: 'utf8'
  });
  assert.match(output, /FLiP 1\.4\.0 \(versionCode 10\)/);
});

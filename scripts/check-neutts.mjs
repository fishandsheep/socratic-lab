import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const root = dirname(require.resolve('neuttsjs'));
try {
  require('neuttsjs');
} catch (error) {
  // The upstream installer can mistake a glibc system with a musl loader for Alpine.
  if (process.platform !== 'linux' || process.arch !== 'x64' ||
      !process.report.getReport().header.glibcVersionRuntime ||
      require('neuttsjs/package.json').version !== '1.0.0') throw error;

  const url = 'https://github.com/querycatai/neuttsjs/releases/download/1.0.0/neuttsjs-linux-x64-release.tar.gz';
  const response = await fetch(url);
  if (!response.ok) throw new Error(`NeuTTS download failed: HTTP ${response.status}`);
  const input = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(input).digest('hex') !==
      'e061dd6456b513291bdee4dfe323077c299200c698b57d341c112435d7c349d5') {
    throw new Error('Unexpected NeuTTS archive checksum');
  }
  mkdirSync(join(root, 'addon'), { recursive: true });
  execFileSync('tar', ['-xzf', '-', '-C', root, 'addon/neuttsjs.node'], { input });
  require('neuttsjs');
}
console.log('NeuTTS native module OK');

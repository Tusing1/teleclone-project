import { readFileSync, writeFileSync, rmSync } from 'node:fs';

if (process.argv.includes('--after-sync')) {
  // Swift package paths use forward slashes, including for archives prepared on Windows.
  const file = 'ios/App/CapApp-SPM/Package.swift';
  const swift = readFileSync(file, 'utf8');
  writeFileSync(file, swift.replace(/path: "[^"]+"/g, path => path.replaceAll('\\', '/')));
} else {
  // Keep web-only installation and service-worker files out of the mobile package.
  const index = 'dist-native/index.html';
  const html = readFileSync(index, 'utf8').replace(/<link rel="manifest"[^>]+>/g, '');
  writeFileSync(index, html);
  for (const file of ['sw.js', 'push-events.js', 'StudyGram-install-guide.txt', 'downloads/StudyGram.mobileconfig',
    'manifest.webmanifest', '_headers', 'robots.txt']) {
    rmSync('dist-native/' + file, { force: true });
  }
}

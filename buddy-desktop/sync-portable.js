const fs = require('fs');
const path = require('path');

const src = __dirname;
const appDir = path.resolve(src, '..', 'BuddyDesktop-portable', 'resources', 'app');

if (!fs.existsSync(appDir)) {
  console.warn('[sync] 未找到便携版目录，已跳过：' + appDir);
  process.exit(0);
}

const files = [
  ['main.js', 'main.js'],
  ['preload.js', 'preload.js'],
  ['package.json', 'package.json'],
  ['renderer/index.html', 'renderer/index.html'],
  ['renderer/renderer.js', 'renderer/renderer.js'],
];

for (const [from, to] of files) {
  const target = path.join(appDir, to);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(src, from), target);
}

console.log('[sync] 已同步 ' + files.length + ' 个文件到便携版');

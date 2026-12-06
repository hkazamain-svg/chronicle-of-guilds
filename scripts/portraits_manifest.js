// portraits/ 以下のフォルダを走査し、フォルダごとの画像ファイル一覧を JSON にする
// 出力: src/portraits.generated.json  例 { "male_ore": ["01.png", ...], "npc_garick": ["garick.png"] }
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', 'portraits');
const out = path.join(__dirname, '..', 'src', 'portraits.generated.json');
const manifest = {};
if (fs.existsSync(root)) {
  for (const dir of fs.readdirSync(root).sort()) {
    const full = path.join(root, dir);
    if (!fs.statSync(full).isDirectory()) continue;
    manifest[dir] = fs
      .readdirSync(full)
      .filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  }
}
fs.writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n');
const total = Object.values(manifest).reduce((n, list) => n + list.length, 0);
console.log(`portraits: ${total} images in ${Object.keys(manifest).length} folders`);

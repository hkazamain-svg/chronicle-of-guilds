// CSS と JS を1枚の HTML にまとめる
const fs = require('fs');
const [cssPath, jsPath, outPath] = process.argv.slice(2);
const css = fs.readFileSync(cssPath, 'utf8');
const js = fs.readFileSync(jsPath, 'utf8').replace(/<\/script/gi, '<\\/script');
fs.writeFileSync(
  outPath,
  `<!doctype html>
<html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="ギルド年代記">
<meta name="theme-color" content="#020617">
<title>Chronicle of Guilds</title>
<style>${css}
html,body{background:#020617;margin:0}</style></head>
<body><div id="root"></div>
<script>${js}</script>
</body></html>
`
);

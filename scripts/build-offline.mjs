/**
 * 產生內測用離線包：單一 HTML，雙擊即可開啟。
 *
 * 用法：pnpm build:offline v1.0.0-beta.1
 * 產物：dist-offline/endfield-playground-<tag>.html
 */
import { readdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

/** 發佈 tag 的格式：v<major>.<minor>.<patch>-beta.<n> */
const TAG_PATTERN = /^v\d+\.\d+\.\d+-beta\.\d+$/;

/** 專案根目錄 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** 產物資料夾，與 `vite.offline.config.ts` 的 outDir 一致 */
const outDir = path.join(root, 'dist-offline');

/**
 * 檢查產物沒有引用任何外部檔案。開發用模組由 `singleHtml` plugin 在打包時檢查。
 *
 * @param {string} html 產物內容
 * @returns {string[]} 問題清單；空陣列表示通過
 */
function findExternalReferences(html) {
    /** 去掉行內 script 的內容，只檢查標籤本身，避免誤判程式碼中的字串 */
    const markup = html.replace(/(<script[^>]*>)[\s\S]*?<\/script>/g, '$1</script>');
    const attributes = [
        ...markup.matchAll(/<(?:script|link|img)\b[^>]*?\s(?:src|href)="([^"]*)"/g),
    ];
    const cssUrls = [...markup.matchAll(/url\(\s*["']?([^"')]{0,200})/g)];
    const cssImports = [...markup.matchAll(/@import\s+["']([^"']+)/g)];
    return [...attributes, ...cssUrls, ...cssImports]
        .map((match) => match[1])
        .filter((url) => !url.startsWith('data:') && !url.startsWith('#'));
}

const tag = process.argv[2] ?? '';
if (!TAG_PATTERN.test(tag)) {
    console.error(`tag 格式不符：「${tag}」。應為 v<major>.<minor>.<patch>-beta.<n>`);
    process.exit(1);
}

/** 由 Navbar 讀取並顯示於頂欄 */
process.env.VITE_APP_VERSION = tag;
await build({ root, configFile: path.join(root, 'vite.offline.config.ts'), mode: 'offline' });

const files = readdirSync(outDir);
if (files.join() !== 'index.html') {
    console.error(`產物應只有 index.html，實際為：${files.join('、')}`);
    process.exit(1);
}

const builtFile = path.join(outDir, 'index.html');
const external = findExternalReferences(readFileSync(builtFile, 'utf8'));
if (external.length > 0) {
    console.error(`產物仍引用外部檔案：\n${external.join('\n')}`);
    process.exit(1);
}

const target = path.join(outDir, `endfield-playground-${tag}.html`);
renameSync(builtFile, target);
console.log(
    `離線包：${path.relative(root, target)}（${(statSync(target).size / 1e6).toFixed(1)} MB）`,
);

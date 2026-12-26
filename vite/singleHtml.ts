import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/** 不得進入離線包的原始碼位置（相對於專案根目錄，以 `/` 分隔） */
const FORBIDDEN_MODULES =
    /^(?:src\/app\/dev|dev|docs|spec|tutorial|scripts|\.storybook|.*__tests__)\/|\.(?:stories|test|spec)\.[a-z]+$/;

/** favicon 在 `public/` 內的檔名；public 檔案不經 Vite 處理，須自行內嵌 */
const FAVICON = 'favicon.svg';

/**
 * 找出打包結果中不該出現的模組。
 *
 * @param moduleIds 打包後 chunk 內的模組絕對路徑
 * @param root 專案根目錄
 * @returns 違規模組的相對路徑
 */
function findForbiddenModules(moduleIds: string[], root: string): string[] {
    return moduleIds
        .map((id) => path.relative(root, id.replace(/\?.*$/, '')).replaceAll('\\', '/'))
        .filter((id) => !id.includes('node_modules/') && FORBIDDEN_MODULES.test(id));
}

/**
 * 跳脫會讓 HTML 解析器提前結束 script 或進入註解狀態的字串。
 *
 * @param code 打包後的 JS
 * @returns 可安全放進行內 script 的 JS
 */
function escapeInlineScript(code: string): string {
    return code.replace(/<\/(script)/gi, '<\\/$1').replaceAll('<!--', '\\x3C!--');
}

/**
 * 把 JS、CSS、favicon 併入 `index.html`，使產物成為可直接雙擊開啟的單一檔案。
 *
 * 瀏覽器在 `file://` 下會擋住外部 module script，行內的則不受限制。圖片與字型由
 * `build.assetsInlineLimit` 內嵌，不在此處理。
 *
 * 混入開發用模組，或仍有未內嵌的檔案時，打包會失敗。
 *
 * @returns Vite plugin
 */
export function singleHtml(): Plugin {
    /** 專案根目錄，於 `configResolved` 取得 */
    let root = '';
    /** `public/` 的絕對路徑，於 `configResolved` 取得 */
    let publicDir = '';

    return {
        name: 'single-html',
        apply: 'build',
        enforce: 'post',
        configResolved(config) {
            root = config.root;
            publicDir = config.publicDir;
        },
        generateBundle(_options, bundle) {
            const html = bundle['index.html'];
            if (html?.type !== 'asset') return this.error('找不到 index.html');

            let source = String(html.source);
            for (const [fileName, output] of Object.entries(bundle)) {
                if (output === html) continue;
                let tag: RegExp;
                let inlined: string;
                if (output.type === 'chunk') {
                    const forbidden = findForbiddenModules(output.moduleIds, root);
                    if (forbidden.length > 0) {
                        this.error(`離線包混入開發用模組：\n${forbidden.join('\n')}`);
                    }
                    tag = /<script [^>]*src="([^"]+)"[^>]*><\/script>/;
                    inlined = `<script type="module">${escapeInlineScript(output.code)}</script>`;
                } else if (fileName.endsWith('.css')) {
                    tag = /<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/;
                    inlined = `<style>${String(output.source)}</style>`;
                } else {
                    return this.error(`未內嵌的檔案：${fileName}`);
                }
                if (!tag.exec(source)?.[1]?.endsWith(fileName)) {
                    this.error(`index.html 未引用 ${fileName}，無法內嵌`);
                }
                /** 以函式取代，避免程式碼中的 `$&` 等字樣被當成取代語法 */
                source = source.replace(tag, () => inlined);
                delete bundle[fileName];
            }

            const favicon = readFileSync(path.join(publicDir, FAVICON)).toString('base64');
            html.source = source.replace(
                /(<link rel="icon"[^>]*href=")[^"]+/,
                (_match, prefix: string) => `${prefix}data:image/svg+xml;base64,${favicon}`,
            );
        },
    };
}

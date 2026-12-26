import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Plugin } from 'vite';

/** 單一圖示資料；`body` 為 SVG 內容，其餘欄位（尺寸、旋轉等）原樣保留 */
type IconData = { body: string } & Record<string, unknown>;

/** `@iconify-json/lucide` 的 `icons.json` 中會用到的欄位 */
interface LucideCollection {
    /** 圖示集前綴，固定為 `lucide` */
    prefix: string;
    /** 圖示預設寬度 */
    width?: number;
    /** 圖示預設高度 */
    height?: number;
    /** 圖示名稱對應的資料 */
    icons: Record<string, IconData>;
    /** 別名；`parent` 指向 `icons` 或另一個別名，其餘欄位覆寫 parent */
    aliases?: Record<string, { parent: string } & Record<string, unknown>>;
}

/** 比對程式碼中的 lucide 圖示名稱，例如 `i-lucide-undo-2` */
const ICON_PATTERN = /\bi-lucide[-:]([a-z0-9]+(?:-[a-z0-9]+)*)/g;

/**
 * 取得圖示資料，別名會展開為實際內容。
 *
 * @param collection 完整的 lucide 圖示集
 * @param name 不含前綴的圖示名稱
 * @returns 可直接放進 Iconify 圖示集的資料
 * @throws 圖示不存在時拋出，讓打包失敗，而不是留到執行期才向外部 API 索取
 */
function resolveIcon(collection: LucideCollection, name: string): IconData {
    const icon = collection.icons[name];
    if (icon) return icon;
    const alias = collection.aliases?.[name];
    if (!alias) throw new Error(`找不到圖示 i-lucide-${name}`);
    const { parent, ...overrides } = alias;
    return { ...resolveIcon(collection, parent), ...overrides };
}

/**
 * 打包時把用到的 lucide 圖示內嵌到 HTML，使頁面不需向 `api.iconify.design` 取得圖示。
 *
 * 從打包後的 chunk 蒐集名稱，因此 Nuxt UI 內建的預設圖示也包含在內，新增圖示時不必維護清單。
 * 名稱必須以完整字串出現在程式碼中；以樣板字串拼接的名稱不會被蒐集。
 *
 * 資料放在 `IconifyPreload`，`@iconify/vue` 載入時會自動讀取。此 script 為行內的一般 script，
 * 一定早於 module script 執行。dev server 沒有 bundle，維持原本的線上取得方式。
 *
 * @returns Vite plugin
 */
export function inlineLucideIcons(): Plugin {
    return {
        name: 'inline-lucide-icons',
        apply: 'build',
        transformIndexHtml: {
            order: 'post',
            handler(_html, { bundle }) {
                const names = new Set<string>();
                for (const output of Object.values(bundle ?? {})) {
                    if (output.type !== 'chunk') continue;
                    for (const match of output.code.matchAll(ICON_PATTERN)) names.add(match[1]!);
                }
                if (names.size === 0) return;

                const path = createRequire(import.meta.url).resolve(
                    '@iconify-json/lucide/icons.json',
                );
                const collection = JSON.parse(readFileSync(path, 'utf8')) as LucideCollection;
                const { prefix, width, height } = collection;
                const icons = Object.fromEntries(
                    [...names].sort().map((name) => [name, resolveIcon(collection, name)]),
                );
                /** 跳脫 `<`，避免 SVG 內容提前結束 script 標籤 */
                const data = JSON.stringify({ prefix, width, height, icons }).replaceAll(
                    '<',
                    '\\u003c',
                );
                return [
                    {
                        tag: 'script',
                        children: `window.IconifyPreload=${data}`,
                        injectTo: 'head-prepend',
                    },
                ];
            },
        },
    };
}

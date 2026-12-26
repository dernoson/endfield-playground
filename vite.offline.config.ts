import { defineConfig, mergeConfig } from 'vite';
import baseConfig from './vite.config';
import { singleHtml } from './vite/singleHtml';

/**
 * 離線包設定：在一般設定之上，把所有資源併成單一 HTML。
 *
 * 由 `scripts/build-offline.mjs` 使用；`mode` 固定為 `offline`，路由依此改用 hash history。
 */
export default mergeConfig(
    baseConfig,
    defineConfig({
        mode: 'offline',
        base: './',
        plugins: [singleHtml()],
        build: {
            outDir: 'dist-offline',
            /** 圖片與字型一律轉成 data URI */
            assetsInlineLimit: Number.MAX_SAFE_INTEGER,
            cssCodeSplit: false,
            copyPublicDir: false,
            /** 單一檔案必然超過預設門檻，警告沒有意義 */
            chunkSizeWarningLimit: Number.MAX_SAFE_INTEGER,
            rolldownOptions: { output: { codeSplitting: false } },
        },
    }),
);

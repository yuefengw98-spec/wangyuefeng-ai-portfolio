# 王越峰 AI Portfolio｜长期维护源码

这是当前 Cloudflare Pages 作品集的长期维护源码版。视觉、内容、移动端样式和分享卡片均以最终静态版本为基准恢复，构建后生成 `dist/`。

## 本地运行

需要安装 Node.js 18 或更高版本。

```bash
npm run dev
```

浏览器打开：`http://127.0.0.1:4173`

## 构建与检查

```bash
npm run check
```

构建结果位于：`dist/`

## Cloudflare Pages 配置

- Framework preset：`None`
- Build command：`npm run build`
- Build output directory：`dist`
- Production branch：`main`

## 日常修改位置

- 网站内容：`src/data/site-content.json`
- 页面逻辑：`src/app/app.js`
- 全站样式：`src/styles/app.css`
- 分享卡片和页面标题：`index.html`
- 图片、证书、摄影、简历等资源：`public/assets/`

修改后先执行 `npm run check`，再提交到 GitHub。Cloudflare Pages 会从 `main` 分支自动构建并更新。

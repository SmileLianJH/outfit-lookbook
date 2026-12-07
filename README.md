# 穿搭手册裂变选购平台（V2 Cloudflare 版）

将多品牌穿搭 PDF（分离式、同页混排式、纯图/曲转文字式）自动裂变为可直接分享、浏览、搜索和选品的移动端网站。访客无需登录，购物车仅在当前会话内隔离保存，不包含支付结算。

## 架构概览（V2）

- **前端**：React + Vite + TypeScript，由 **Cloudflare Workers Static Assets** 托管（无平台徽标遮挡）。
- **后端**：**Hono on Cloudflare Workers**（`worker/`），统一处理鉴权、目录、导入、校对、媒体与公开快照。
- **数据库与存储**：**Cloudflare D1**（SQLite，迁移位于 `migrations/`）+ **Cloudflare R2**（存储原始 PDF、裁切 WebP 与已发布快照 JSON）。
- **PDF 解析与视觉识图**：
  - 管理员浏览器端利用 `pdfjs-dist` + `<canvas>` 完成 3 秒预检、通用 4 模式识别与 WebP 裁图。
  - 无文本层/曲转文字 PDF 自动调用服务端 `/api/admin/ai/analyze-page`：优先使用后台配置的外部视觉模型，未配置时自动降级为 **Cloudflare Workers AI 内置免费视觉模型**（`@cf/meta/llama-3.2-11b-vision-instruct`）。
- **多设备管理员登录**：原生账号密码 + `PBKDF2-SHA256` + 30 天 `HttpOnly` 会话 Cookie，支持手机与电脑同时登录、在线设备管理与自助改密。
- **访客购物车隔离**：使用 `sessionStorage`（按 `slug + snapshotVersion` 隔离）并在加载时自动清理旧版 `localStorage` 残留，确保同一分享链接不串上一位访客的数据。

## 本地运行与测试

```powershell
# 前端开发
npm.cmd run dev

# Worker 全栈本地仿真（需先生成本地 D1）
npm.cmd run db:migrate:local
npm.cmd run build
npm.cmd run dev:worker

# 测试与构建
npm.cmd test
npm.cmd run build
```

## 首次部署到 Cloudflare（`*.workers.dev`）

1. 登录 Cloudflare CLI：
   ```powershell
   npx.cmd wrangler login
   ```
2. 创建 D1 数据库与 R2 存储桶：
   ```powershell
   npx.cmd wrangler d1 create outfit-lookbook-db
   npx.cmd wrangler r2 bucket create outfit-lookbook-media
   ```
   将命令行输出的 `database_id` 填入 `wrangler.jsonc` 中 `d1_databases[0].database_id`。
3. 执行远程数据库迁移：
   ```powershell
   npm.cmd run db:migrate:remote
   ```
4. 配置生产 Secrets（`AI_SECRET_ENCRYPTION_KEY` 可用 `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` 生成）：
   ```powershell
   npx.cmd wrangler secret put ADMIN_EMAIL
   npx.cmd wrangler secret put ADMIN_PASSWORD
   npx.cmd wrangler secret put AI_SECRET_ENCRYPTION_KEY
   ```
5. 构建并手动部署（建议生产构建设置 `VITE_DEMO_MODE=false`）：
   ```powershell
   $env:VITE_DEMO_MODE="false"
   npm.cmd run deploy
   ```
6. 登录后在后台导入 72 页基准 PDF（`参考PDF/𝗶-𝗻𝗹𝗶𝗳𝗲26秋穿搭手册.pdf`），校对并点击「发布更新」即可生成公开分享链接。

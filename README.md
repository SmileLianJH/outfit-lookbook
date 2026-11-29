# i-nlife 穿搭手册裂变平台

将品牌穿搭 PDF 转为可直接分享、浏览和选购的移动端页面。访客无需登录，购物车保存在本机，不包含支付结算。

## 线上地址

- 分享与管理入口：https://outfit-lookbook.netlify.app
- 管理员登录：https://outfit-lookbook.netlify.app/admin/login

## 本地运行

```bash
npm install
npm run dev
```

- 分享站演示：<http://localhost:5173/s/i-nlife-autumn-2026>
- 管理后台演示：<http://localhost:5173/admin>

本地默认启用示例数据。生产构建时设置 `VITE_DEMO_MODE=false`，公开页会改读 Netlify 已发布快照。

## 常用命令

```bash
npm test
npm run build
npm run preview
```

测试包括购物车合并、复制格式、PDF 页面分类、货号关联、API Key 加密、SSRF 防护和真实参考 PDF 的 169 个唯一货号提取。

## Netlify 初始化

1. 将仓库连接到 Netlify，构建命令使用 `npm run build`，发布目录使用 `dist`。
2. 项目包含 `@netlify/database`，首次部署会自动准备 Netlify DB；`netlify/database/migrations` 中的迁移会在发布时执行。
3. 在 Netlify Identity 中启用邀请制登录，只邀请管理员邮箱，不要开放注册。
4. 在 Netlify 项目的 `Keys and secrets` 中添加以下 Functions 环境变量，并将两个密钥标记为 Secret：

```text
ADMIN_EMAIL=管理员邮箱
AI_SECRET_ENCRYPTION_KEY=32字节Base64密钥
INTERNAL_JOB_SECRET=随机长字符串
```

5. 设置构建变量：

```text
VITE_DEMO_MODE=false
```

6. 关闭 Netlify 自动充值，保留免费版 300 credits 的硬上限。

生成两个服务端密钥：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

第一个用于 `AI_SECRET_ENCRYPTION_KEY`，第二个用于 `INTERNAL_JOB_SECRET`。主加密密钥还需要另行保存在密码管理器中；丢失后无法解密数据库里保存的模型 Key。

## 模型配置

在后台“模型设置”中配置：

- `DeepSeek 官方`：Base URL 使用 `https://api.deepseek.com`，主模型通常可用 `deepseek-flash`。
- `OpenAI 兼容接口`：可填写 OpenRouter 或其他兼容服务的 HTTPS 地址。
- `DeepSeek OCR 优先`：先调用 DeepSeek OCR，再由主模型整理商品字段。
- `视觉模型 OCR`：直接把商品页图片交给主模型。

保存后 API Key 使用 AES-256-GCM 加密进入 Netlify DB。浏览器只会收到末四位。接口会拒绝 HTTP、localhost、私网 IP 和云元数据地址。

## 数据与上传

- 单份 PDF 首版限制约 100MB。
- 浏览器按每片 4MB 上传；PDF 总量不受 4MB 单请求限制。
- 分片存入私有 Netlify Blobs，后台通过 Background Function 处理，单次最长 15 分钟。
- 每次任务保存已处理页数；大批量文件会继续启动下一批。
- 穿搭图、商品图和色卡写入 `site-media`，通过 `/media/*` 以不可变缓存返回。
- 已发布快照写入 `published`，公开站只读快照，不查询数据库或调用 AI。
- 分享链接可轮换；旧链接立即失效。

## 主要接口

| 方法 | 路径 | 用途 |
|---|---|---|
| `GET` | `/api/public/sites/:slug/snapshot` | 获取已发布分享快照 |
| `GET` | `/media/*` | 获取图片资产 |
| `GET/POST` | `/api/admin/directories` | 目录列表与创建 |
| `PATCH` | `/api/admin/directories/:id` | 修改目录 |
| `POST` | `/api/admin/directories/:id/share/rotate` | 轮换分享令牌 |
| `POST` | `/api/admin/directories/:id/publish` | 发布快照 |
| `POST` | `/api/admin/uploads/init` | 初始化分片上传 |
| `PUT` | `/api/admin/uploads/:id/chunks/:index` | 上传单个分片 |
| `POST` | `/api/admin/uploads/:id/complete` | 完成上传并启动识别 |
| `GET` | `/api/admin/imports/:id` | 查看任务与校对问题 |
| `GET/POST` | `/api/admin/ai/providers` | 模型配置列表与创建 |
| `PUT` | `/api/admin/ai/providers/:id` | 修改模型与 Key |
| `POST` | `/api/admin/ai/providers/:id/test` | 测试模型连接 |
| `PATCH` | `/api/admin/products/:id` | 校对商品 |
| `PATCH` | `/api/admin/looks/:id` | 校对穿搭关联 |

所有 `/api/admin/*` 接口都会在服务端验证 Netlify Identity 用户，并检查邮箱或 `admin` 角色。

## 设计与性能

- 公开站手机优先，支持触摸划卡、键盘切换、深链和减少动态效果设置。
- 穿搭图片使用 WebP；完整目录图片总量约 6-8MB。
- 访客只预取当前及相邻穿搭，不访问原始 PDF。
- 首页 JS 和 CSS 的 gzip 体积合计约 154KB。

## 当前边界

- 不包含支付、订单、库存、会员和跨设备购物车。
- 分享链接是不可猜地址，不是企业级机密系统。
- 商品源图分辨率由 PDF 决定，不做超出源图能力的放大。
- 首版公开分享要求 Netlify 项目为公开站点；管理权限由应用内 Identity 保护。

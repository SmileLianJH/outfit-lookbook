# HANDOFF

## 0. 当前 Git 快照

- 检查时间：2026-12-06
- 当前分支：`main`
- GitHub 远程：`https://github.com/SmileLianJH/outfit-lookbook.git`
- 当前 `HEAD`：`8ff65f6`（`V1: release outfit lookbook platform [skip netlify]`，标签 `V1`，已与 `origin/main` 同步）
- 线上 Netlify 基线：提交 `36c9e8b`、部署 `6b0d19bd855515507a73611b`
- V1 状态：已提交并推送至 GitHub（`netlify.toml` 已配置 `ignore = "exit 0"`）
- Git 环境：`.git/index.lock` 已不存在；已将当前仓库路径加入本机 `git config --global safe.directory`

当前工作区本地未提交的变更包括：

- 修复商品图跨列串图（`src/domain/product-extraction.ts`、`netlify/functions/process-import.mts`）及单元测试回归用例（`src/domain/product-extraction.test.ts`）。
- 按 72 页新基准样本 `参考PDF/𝗶-𝗻𝗹𝗶𝗳𝗲26秋穿搭手册.pdf` 对齐 3 个集成测试（`src/server/pdf.integration.test.ts`、`src/server/pdf-layout.integration.test.ts`、`src/server/product-extraction.integration.test.ts`）。
- 同步更新 `HANDOFF.md` 与 `docs/问题与版本记录.md`。
- 工作区另保留 5 项未跟踪条目（`.npm-cache/` 与 4 份其他品牌/季节参考 PDF），未动也未提交。

不要执行 `git reset --hard`、`git clean` 或删除 `.git`。未经用户明确同意，不提交、不推送 GitHub、不执行 Netlify 部署。

## 1. 原始目标和验收标准

### 原始目标

将品牌穿搭 PDF 自动裂变为移动端穿搭展示与选品网站：

- 管理员创建品牌/季节目录并上传 PDF。
- 自动拆分穿搭、商品、商品图、色卡和商品资料。
- 通过货号将穿搭与对应的一件或多件单品准确关联。
- 管理员校对后发布为访客无需登录的分享子站。
- 访客查看穿搭，选择颜色、尺码和件数，加入本地购物车。
- 一键复制产品货号、颜色、尺码、定价和件数。
- 不包含支付、订单、库存和会员。
- 后续 PDF 可补充到同一目录，并合并识别结果。

### 验收标准

- 真实 PDF 能完整上传并处理，任务中断后可恢复。
- 穿搭数量、商品数量和货号关联不多不少。
- 每个商品有有效主图、颜色卡、价格、面料和简介。
- 已发布公开页只读快照，不依赖数据库实时查询或 AI。
- 管理员可登录、校对、发布和轮换分享链接。
- 手机端可完成浏览、选品、购物车和复制清单。
- 代码构建通过，核心单元与集成测试通过。

## 2. 已完成内容

- React + Vite + TypeScript 移动优先公开站和管理员后台。
- 穿搭卡册、滑动切换、阅读页、商品卡、颜色/尺码/数量选择和购物车。
- 本地购物车持久化、合并统计和一键复制清单。
- Netlify Functions 管理员 API、公开快照 API 和媒体读取 API。
- PDF 分片上传、Netlify Blobs 存储和 Background Function 处理。
- PDF 页型分类、穿搭分组、商品字段、商品图和色卡提取。
- DeepSeek/OpenAI 兼容模型配置、Key 加密存储和连接测试。
- Netlify DB 数据模型、迁移、目录、商品、穿搭、任务和校对数据。
- Netlify Identity 管理员登录、邀请和密码恢复流程。
- 发布快照、分享令牌轮换和公开站免登录访问。
- 处理任务页级/套级检查点、重试、续跑和重复处理去重。
- 项目问题记录、完整复盘和 `production-readiness-loop` Skill。
- 当前构建成功；线上历史基线记录为提交 `36c9e8b`、部署 `6b0d19bd855515507a73611b`。
- GitHub 远程历史已恢复到 `07402c7`。

## 3. 正在进行、尚未完成的内容

### 商品图跨列错误

- 已在本地代码修复并完成回归验证：
  - 确认第 21 页 `Z66BQ8181`（图高偏移 `32.6pt`）与 `V66BL8500`（窄图宽 `73.8pt`）两例跨列串图均已修复，全本 12 个商品目录页共 169 件商品全部唯一命中同列主图。
  - 同列缺失时返回 `null`，转由 AI 或占位图兜底并记录校对问题，不再借用相邻列图片。

### 历史商品图片重建

- 代码已本地修复，但尚未触发线上重新处理或部署，避免在未获授权/额度不足时触发 AI 和部署成本。

### Netlify 徽标遮挡

- Free 项目右下角自动注入 `Powered by Netlify`。
- 当前套餐无法永久关闭，尚未迁移或升级。

### V1 发布

- 最新代码将作为 V1 提交到 GitHub。
- 已通过 `netlify.toml` 关闭 Git 自动构建。
- 不部署 Netlify；必须在用户明确同意后才允许手动部署。

## 4. 已做出的关键决策及原因

- 使用 Netlify Free：降低首版成本；代价是 credits、日志保留期和徽标限制。
- 使用分片上传 + Background Function：避免单个请求承载整份大 PDF。
- 使用 Blob 私有存储 + `/media/*`：减少数据库压力并支持长期缓存。
- 公开站读取版本化快照：避免访客访问触发 DB 或 AI，降低延迟和成本。
- 内容校对与代码部署分离：商品和文案错误优先修改数据，不重复部署。
- AI Key 服务端 AES-256-GCM 加密：密钥不进入浏览器、日志或公开快照。
- 只提取 PDF 文本和局部图片，AI 作为异常页/缺失字段兜底：控制费用和数据暴露。
- 固定尺寸集合 XS-XXL，不记录库存：符合当前仅展示和选品的产品边界。
- 不实现支付和订单：避免引入交易、库存和履约复杂度。
- 导入任务使用幂等检查点：防止切页、超时和重试造成重复数据。
- V1 只推送 GitHub，不部署 Netlify：避免 Free credits 继续消耗。
- `netlify.toml` 的 `ignore = "exit 0"`：Git 推送会产生跳过记录，但不会自动构建或发布；手动部署仍可执行。

## 5. 修改过的文件及作用

Git 没有基线，因此不能列出 Git 意义上的“已修改文件”。以下是当前项目的主要文件分组和作用。

### 根目录

- `package.json`：依赖和 `dev`、`build`、`test`、`preview`、数据库命令。
- `netlify.toml`：Netlify 构建、Functions、SPA 重写和缓存头配置；当前禁止 Git 自动构建。
- `vite.config.ts`、`vitest.config.ts`、`tsconfig*.json`：前端构建和测试配置。
- `.env.example`：环境变量名称示例，不含真实值。
- `README.md`：项目说明、初始化、接口和运行命令。
- `index.html`：前端入口。

### `src/`

- `src/pages/`：公开卡册、穿搭阅读页、管理员登录和后台页面。
- `src/components/`：购物车气泡/抽屉、商品卡、商品选择面板和穿搭卡册。
- `src/hooks/`：购物车、剪贴板和公开快照读取。
- `src/domain/`：购物车、目录、PDF 版面、商品提取和类型定义。
- `src/server/`：导入校对、检查点、重试、加密、校验和安全逻辑及其测试。
- `src/lib/`：API 客户端、导入轮询和进度计算。
- `src/data/`：本地演示数据和生成目录。
- `src/styles.css`：全局和响应式视觉样式。

### `netlify/`

- `netlify/functions/`：18 个管理员、上传、导入、AI、媒体和公开快照函数。
- `netlify/lib/`：鉴权、数据库、PDF 运行时、Blob、HTTP 和检查点封装。
- `netlify/database/migrations/`：数据库结构迁移。

### 其他

- `db/`：Drizzle 数据库定义。
- `public/pdfjs-wasm/`：PDF.js 所需 WASM 和回退资源。
- `scripts/`：演示目录与 PDF 分析脚本。
- `docs/问题与版本记录.md`：当前基线、未解决问题和问题模板。
- `docs/项目复盘-穿搭手册裂变平台.md`：完整项目复盘。
- `docs/skills/production-readiness-loop-validation.md`：Skill 验证记录。
- `.agents/skills/production-readiness-loop/`：生产就绪与发布反馈循环 Skill。
- `参考PDF/`：多品牌 PDF 样本。
- `参考PDF/𝗶-𝗻𝗹𝗶𝗳𝗲26秋穿搭手册.pdf`：真实 PDF 集成测试使用的唯一路径。

## 6. 已运行的测试、构建命令和结果

### `npm.cmd test`

- 结果：全部通过
- 测试文件：27 个通过，0 个失败，共 27 个
- 测试用例：94 个通过，0 个失败，共 94 个
- 覆盖内容：
  - `src/domain/product-extraction.test.ts`：含两列高度不一致、窄版单品图、单侧缺图不借图、紧密列防串图 5 个单元测试。
  - `src/server/pdf.integration.test.ts`：已对齐 72 页参考 PDF，提取 169 个唯一货号。
  - `src/server/pdf-layout.integration.test.ts`：已对齐 72 页参考 PDF（第 30 页、第 7 页及 60 个穿搭页共 105 套穿搭、158 个关联货号）。
  - `src/server/product-extraction.integration.test.ts`：已配置本地 OpenJPEG WASM，覆盖第 19 页 16 件商品、第 21 页 `Z66BQ8181` 与 `V66BL8500` 防串图、全本 12 个商品目录页 169 件商品唯一命中同列主图。

### `npm run build`

- 结果：成功
- TypeScript 构建成功
- Vite 成功转换 2640 个模块
- 已生成 `dist/`
- 主 JS gzip 约 141.72 KB，CSS gzip 约 11.85 KB

### 本次未运行

- 未启动 `npm run dev`
- 未运行 Playwright 或真实手机端测试
- 未执行 Netlify 预览/生产部署
- 未执行数据库迁移
- 未调用真实 AI 或重新处理 PDF

## 7. 失败尝试和已知问题

- Windows PowerShell 执行策略禁止直接运行 `npm.ps1`，本地需使用 `npm.cmd test` / `npm.cmd run build`。
- 修复商品图跨列匹配后，线上历史资产仍需在确认额度与授权后重建。
- Netlify Free 额度曾耗尽，生产部署和 Agent 运行暂停；当前不要推送或部署。
- Netlify Free 注入的右下角徽标会遮挡手机端购物车或金额。
- 管理员使用应用 Identity 账号，不是 Netlify 控制台账号；密码重置后旧密码失效，邀请/恢复链接一次性使用。
- `.npm-cache/` 和 4 份非基准参考 PDF 当前未跟踪，不应随意提交。
- `dist/` 已重新生成，但被 `.gitignore` 排除。

## 8. 下一步具体任务

1. 用户确认本地改动后，按需选择是否提交并推送本次修复，以及是否确认 Netlify 未产生自动部署。
2. 在用户明确同意并确认额度后，决定是否执行手动部署及线上历史商品图资产重建。
3. 决定 `.npm-cache/` 是否写入 `.gitignore` 或清理，以及 Netlify Free 徽标处理方案。

## 9. 环境变量名称和启动命令

环境变量名称：

```text
AI_SECRET_ENCRYPTION_KEY
ADMIN_EMAIL
INTERNAL_JOB_SECRET
VITE_DEMO_MODE
```

不要在本文件、代码、日志或 Git 中写入任何密钥值。

安装和启动：

```powershell
npm install
npm run dev
```

本地地址：

```text
http://localhost:5173/admin
http://localhost:5173/s/i-nlife-autumn-2026
```

验证与构建：

```powershell
npm test
npm run build
npm run preview
```

数据库迁移：

```powershell
npm run db:generate
npm run db:migrate
```

## 10. 未提交改动和注意事项

- V1 变更尚未提交；当前 `.git/index.lock` 阻止索引操作。
- 不要执行 `git reset --hard`、`git clean`、删除 `.git` 或重新初始化仓库，这些操作可能清空当前唯一工作副本。
- 不得部署 Netlify；V1 只推送 GitHub。
- `netlify.toml` 已设置 Git 构建永远跳过，手动部署仍可从 Netlify CLI 或 API 执行。
- 不要删除 `参考PDF/`、商品图片、示例图、`.agents/`、`docs/` 或 `tmp/`，除非用户明确同意。
- `.npm-cache/` 不应提交；需要时先与用户确认如何忽略或清理。
- 当前构建产物来自本次 `npm run build`。
- 本文件更新完成后，只执行锁文件清理、V1 提交、标签和推送。

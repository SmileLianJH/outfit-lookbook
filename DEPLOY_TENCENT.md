# 腾讯云轻量服务器 Docker 部署手册

适用镜像：**Ubuntu24.04-Docker29 29.6.1**（或任意已装 Docker Compose 的 Linux 服务器）。

---

## 第一步：放行服务器防火墙端口

在 **腾讯云控制台 → 轻量应用服务器 → 防火墙** 中确认已放行以下端口：
- `22`（SSH 登录）
- `80`（HTTP 访问 / 备案前直接用 IP 访问 / Caddy 证书校验）
- `443`（HTTPS 访问，域名备案通过后使用）

---

## 第二步：拉取代码并生成 `.env` 配置

在腾讯云控制台点击 **「登录」**（网页终端）或用 SSH 登录服务器，依次执行：

```bash
# 1. 拉取项目代码
git clone https://github.com/SmileLianJH/outfit-lookbook.git
cd outfit-lookbook

# 2. 复制环境变量模板
cp .env.example .env

# 3. 一键生成安全随机密钥并写入 .env（然后再改你的管理员邮箱和密码）
sed -i "s|请替换为64位随机十六进制字符串|$(openssl rand -hex 32)|" .env
sed -i "s|请替换为44位Base64字符串|$(openssl rand -base64 32)|" .env

# 4. 编辑管理员邮箱和密码（把 ADMIN_EMAIL 和 ADMIN_PASSWORD 改成你自己的）
nano .env
```

> `nano` 保存退出快捷键：`Ctrl + O` → 回车保存 → `Ctrl + X` 退出。

---

## 第三步：阶段一上线（备案前，直接用公网 IP 访问）

```bash
docker compose up -d --build
```

首次构建约 1~2 分钟。看到 `Started` 后，检查运行状态：

```bash
docker compose ps
curl -s http://127.0.0.1/healthz
```

返回 `{"ok":true}` 即部署成功！
现在直接在浏览器打开：
- 后台管理：`http://你的服务器公网IP/admin/login`

> 所有数据（SQLite 数据库、上传的 PDF、拆分出的穿搭图/商品图/色卡）全部保存在服务器当前目录的 `./data` 文件夹中，重启或升级容器均不会丢失。

---

## 第四步：阶段二上线（域名 ICP 备案通过后，开启自动免费 HTTPS）

1. 在腾讯云 **DNS 解析** 中添加一条 `A` 记录，将你的域名（如 `look.yourdomain.com`）指向 **服务器公网 IP**。
2. 编辑 `.env` 文件：
   ```bash
   nano .env
   ```
   修改两行：
   ```env
   APP_BIND=127.0.0.1:8787
   DOMAIN=look.yourdomain.com
   ```
3. 启用 Caddy 自动 HTTPS：
   ```bash
   docker compose --profile https up -d
   ```
4. 等待约 10~30 秒，Caddy 会自动申请并续期免费 Let's Encrypt HTTPS 证书，之后直接访问：
   - 后台管理：`https://look.yourdomain.com/admin/login`
   - 微信分享链接：`https://look.yourdomain.com/s/你的目录slug`

---

## 日常更新与数据备份

### 拉取最新代码并更新上线（零数据丢失）
```bash
cd ~/outfit-lookbook
git pull origin main
docker compose up -d --build
# 如果已启用 HTTPS，改为：
# docker compose --profile https up -d --build
```

### 备份数据
```bash
tar -czf ~/lookbook-backup-$(date +%Y%m%d).tar.gz ~/outfit-lookbook/data
```

### 查看运行日志
```bash
docker compose logs -f --tail=100 app
```

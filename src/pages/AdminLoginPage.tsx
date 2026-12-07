import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { KeyRound } from "lucide-react";
import { LogoMark } from "../components/LogoMark";
import { adminLogin, getAdminSession } from "../lib/api";

// 仅本地开发显示演示入口，生产环境保持正式的登录提示。
const DEMO_MODE = import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== "false";

export function AdminLoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    document.title = "管理员登录 · 穿搭手册工作台";
    void getAdminSession()
      .then((res) => {
        if (res.authenticated) navigate("/admin", { replace: true });
      })
      .catch(() => undefined);
  }, [navigate]);

  async function login(event: React.FormEvent) {
    event.preventDefault();
    setMessage("");
    setSubmitting(true);
    try {
      await adminLogin(email.trim(), password);
      navigate("/admin");
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "";
      try {
        const parsed = JSON.parse(detail) as { error?: string };
        setMessage(parsed.error || "邮箱或密码不正确");
      } catch {
        setMessage(
          DEMO_MODE
            ? "未连接 Worker 登录服务，本地可直接进入演示后台。"
            : detail || "邮箱或密码不正确",
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="admin-login-page">
      <Link to="/" className="admin-login-page__brand">
        <LogoMark />
      </Link>
      <form className="admin-login-card" onSubmit={login}>
        <KeyRound size={28} />
        <p className="eyebrow">仅限管理员</p>
        <h1>进入内容工作台</h1>
        <p>支持电脑与手机同时登录，登录状态保持 30 天，不再依赖一次性邮件链接。</p>
        <label>
          邮箱
          <input
            type="email"
            autoComplete="username"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label>
          密码
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {message && <p className="form-error">{message}</p>}
        <button
          className="primary-button primary-button--wide"
          type="submit"
          disabled={submitting}
        >
          {submitting ? "正在登录…" : "登录"}
        </button>
        {DEMO_MODE && (
          <Link className="text-button" to="/admin">
            本地进入演示后台
          </Link>
        )}
      </form>
    </main>
  );
}

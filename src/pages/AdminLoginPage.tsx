import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { KeyRound } from "lucide-react";
import { LogoMark } from "../components/LogoMark";

// 仅本地开发显示演示入口，生产环境保持正式的登录提示。
const DEMO_MODE = import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== "false";

export function AdminLoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [inviteToken, setInviteToken] = useState("");
  const [recoveryPending, setRecoveryPending] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const token = window.sessionStorage.getItem("netlify_invite_token");
    if (token) setInviteToken(token);
    const recovery = window.sessionStorage.getItem("netlify_recovery_pending");
    if (recovery) setRecoveryPending(true);
    const callbackError = window.sessionStorage.getItem("netlify_callback_error");
    if (callbackError) {
      setMessage(callbackError);
      window.sessionStorage.removeItem("netlify_callback_error");
    }
    void import("@netlify/identity")
      .then(async ({ getUser }) => {
        const user = await getUser();
        if (user && !token && !recovery) navigate("/admin", { replace: true });
      })
      .catch(() => undefined);
  }, [navigate]);

  async function login(event: React.FormEvent) {
    event.preventDefault();
    setMessage("");
    try {
      const identity = await import("@netlify/identity");
      if (inviteToken) {
        if (password.length < 8) {
          setMessage("密码至少需要 8 个字符。");
          return;
        }
        if (password !== confirmPassword) {
          setMessage("两次输入的密码不一致。");
          return;
        }
        await identity.acceptInvite(inviteToken, password);
        window.sessionStorage.removeItem("netlify_invite_token");
      } else if (recoveryPending) {
        if (password.length < 8) {
          setMessage("密码至少需要 8 个字符。");
          return;
        }
        if (password !== confirmPassword) {
          setMessage("两次输入的密码不一致。");
          return;
        }
        await identity.updateUser({ password });
        window.sessionStorage.removeItem("netlify_recovery_pending");
      } else {
        await identity.login(email, password);
      }
      navigate("/admin");
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : "";
      if (/invalid login credentials/i.test(detail)) {
        setMessage("邮箱或密码不正确。");
        return;
      }
      if (/email not confirmed/i.test(detail)) {
        setMessage("邮箱尚未确认，请先完成邮件确认。");
        return;
      }
      setMessage(
        DEMO_MODE
          ? "登录服务需要在 Netlify 部署中启用。本地可直接进入演示后台。"
          : detail || "邮箱或密码不正确，或管理员邀请尚未完成。",
      );
    }
  }

  const settingPassword = Boolean(inviteToken || recoveryPending);
  const title = inviteToken
    ? "设置管理员密码"
    : recoveryPending
      ? "设置新密码"
      : "进入内容工作台";

  return (
    <main className="admin-login-page">
      <Link to="/" className="admin-login-page__brand">
        <LogoMark />
      </Link>
      <form className="admin-login-card" onSubmit={login}>
        <KeyRound size={28} />
        <p className="eyebrow">
          {inviteToken ? "接受管理员邀请" : recoveryPending ? "重置管理员密码" : "仅限管理员"}
        </p>
        <h1>{title}</h1>
        <p>
          {inviteToken
            ? "设置密码后即可管理目录、模型与分享链接。"
            : recoveryPending
              ? "请输入新的管理员密码，完成后会自动进入工作台。"
            : "上传 PDF、校对识别结果并发布分享链接。"}
        </p>
        {!settingPassword && (
          <label>
            邮箱
            <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
        )}
        <label>
          密码
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {settingPassword && (
          <label>
            确认密码
            <input
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
            />
          </label>
        )}
        {message && <p className="form-error">{message}</p>}
        <button className="primary-button primary-button--wide" type="submit">
          {settingPassword ? "完成设置" : "登录"}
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

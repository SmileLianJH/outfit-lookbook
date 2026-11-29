import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { KeyRound } from "lucide-react";
import { LogoMark } from "../components/LogoMark";

export function AdminLoginPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [inviteToken, setInviteToken] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const token = window.sessionStorage.getItem("netlify_invite_token");
    if (token) setInviteToken(token);
    void import("@netlify/identity")
      .then(async ({ getUser }) => {
        const user = await getUser();
        if (user && !token) navigate("/admin", { replace: true });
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
      } else {
        await identity.login(email, password);
      }
      navigate("/admin");
    } catch {
      setMessage("登录服务需要在 Netlify 部署中启用。本地可直接进入演示后台。");
    }
  }

  return (
    <main className="admin-login-page">
      <Link to="/" className="admin-login-page__brand">
        <LogoMark />
      </Link>
      <form className="admin-login-card" onSubmit={login}>
        <KeyRound size={28} />
        <p className="eyebrow">{inviteToken ? "接受管理员邀请" : "仅限管理员"}</p>
        <h1>{inviteToken ? "设置管理员密码" : "进入内容工作台"}</h1>
        <p>
          {inviteToken
            ? "设置密码后即可管理目录、模型与分享链接。"
            : "上传 PDF、校对识别结果并发布分享链接。"}
        </p>
        {!inviteToken && (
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
        {inviteToken && (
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
          {inviteToken ? "完成设置" : "登录"}
        </button>
        <Link className="text-button" to="/admin">
          本地进入演示后台
        </Link>
      </form>
    </main>
  );
}

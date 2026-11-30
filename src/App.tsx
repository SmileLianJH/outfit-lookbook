import { lazy, Suspense, useEffect, useState } from "react";
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useNavigate,
  useLocation,
} from "react-router-dom";
import { LookbookPage } from "./pages/LookbookPage";
import { PublicLayout } from "./pages/PublicLayout";

const AdminPage = lazy(() =>
  import("./pages/AdminPage").then((module) => ({ default: module.AdminPage })),
);
const AdminLoginPage = lazy(() =>
  import("./pages/AdminLoginPage").then((module) => ({ default: module.AdminLoginPage })),
);
const LookReaderPage = lazy(() =>
  import("./pages/LookReaderPage").then((module) => ({ default: module.LookReaderPage })),
);

// 演示模式只允许在本地开发时自动启用，生产环境始终进入真实登录流程。
const DEMO_MODE = import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== "false";

function IdentityCallbackHandler() {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (!location.hash.includes("_token=")) return;
    void import("@netlify/identity").then(async ({ handleAuthCallback }) => {
      const result = await handleAuthCallback().catch(() => null);
      if (result?.type === "invite" && result.token) {
        window.sessionStorage.setItem("netlify_invite_token", result.token);
        navigate("/admin/login", { replace: true });
      } else if (result?.type === "recovery") {
        window.sessionStorage.setItem("netlify_recovery_pending", "true");
        navigate("/admin/login", { replace: true });
      } else if (result?.user && location.pathname === "/admin/login") {
        navigate("/admin", { replace: true });
      }
    }).catch(() => {
      window.sessionStorage.setItem(
        "netlify_callback_error",
        "登录链接已失效或已被使用，请重新获取。",
      );
      navigate("/admin/login", { replace: true });
    });
  }, [location.hash, location.pathname, navigate]);

  return null;
}

function AdminGuard() {
  const [allowed, setAllowed] = useState(DEMO_MODE);

  useEffect(() => {
    if (DEMO_MODE) return;
    let active = true;
    void import("@netlify/identity")
      .then(async ({ getUser }) => {
        const user = await getUser();
        if (active) setAllowed(Boolean(user));
      })
      .catch(() => {
        if (active) setAllowed(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return allowed ? <AdminPage /> : <Navigate to="/admin/login" replace />;
}

function RootRedirect() {
  const location = useLocation();

  // 邀请链接从首页进入时必须先保留哈希令牌，等待 Identity 完成回调。
  if (location.hash.includes("_token=")) {
    return <div className="route-loading">正在验证登录链接…</div>;
  }

  return (
    <Navigate to={DEMO_MODE ? "/s/i-nlife-autumn-2026" : "/admin/login"} replace />
  );
}

export function App() {
  return (
    <BrowserRouter>
      <IdentityCallbackHandler />
      <Routes>
        <Route path="/" element={<RootRedirect />} />
        <Route path="/s/:slug" element={<PublicLayout />}>
          <Route index element={<LookbookPage />} />
          <Route
            path="look/:lookId"
            element={
              <Suspense fallback={<div className="route-loading">正在打开这一套…</div>}>
                <LookReaderPage />
              </Suspense>
            }
          />
        </Route>
        <Route
          path="/admin/login"
          element={
            <Suspense fallback={<div className="route-loading">正在打开工作台…</div>}>
              <AdminLoginPage />
            </Suspense>
          }
        />
        <Route
          path="/admin"
          element={
            <Suspense fallback={<div className="route-loading">正在打开工作台…</div>}>
              <AdminGuard />
            </Suspense>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

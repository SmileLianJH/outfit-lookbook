import { lazy, Suspense, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { LookbookPage } from "./pages/LookbookPage";
import { PublicLayout } from "./pages/PublicLayout";
import { getAdminSession } from "./lib/api";

const AdminPage = lazy(() =>
  import("./pages/AdminPage").then((module) => ({ default: module.AdminPage })),
);
const AdminLoginPage = lazy(() =>
  import("./pages/AdminLoginPage").then((module) => ({ default: module.AdminLoginPage })),
);
const LookReaderPage = lazy(() =>
  import("./pages/LookReaderPage").then((module) => ({ default: module.LookReaderPage })),
);
const PublicProductsPage = lazy(() =>
  import("./pages/PublicProductsPage").then((module) => ({
    default: module.PublicProductsPage,
  })),
);

// 演示模式只允许在本地开发时自动启用，生产环境始终进入真实登录流程。
const DEMO_MODE = import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== "false";

function AdminGuard() {
  const [status, setStatus] = useState<"checking" | "allowed" | "denied">(
    DEMO_MODE ? "allowed" : "checking",
  );

  useEffect(() => {
    if (DEMO_MODE) return;
    let active = true;
    void getAdminSession()
      .then((res) => {
        if (active) setStatus(res.authenticated ? "allowed" : "denied");
      })
      .catch(() => {
        if (active) setStatus("denied");
      });
    return () => {
      active = false;
    };
  }, []);

  if (status === "checking") {
    return <div className="route-loading">正在验证登录状态…</div>;
  }
  return status === "allowed" ? <AdminPage /> : <Navigate to="/admin/login" replace />;
}

function RootRedirect() {
  return (
    <Navigate to={DEMO_MODE ? "/s/i-nlife-autumn-2026" : "/admin/login"} replace />
  );
}

export function App() {
  return (
    <BrowserRouter>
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
          <Route
            path="products"
            element={
              <Suspense fallback={<div className="route-loading">正在打开全部商品…</div>}>
                <PublicProductsPage />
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

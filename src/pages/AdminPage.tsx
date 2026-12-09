import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  CircleAlert,
  CloudUpload,
  Copy,
  Database,
  ExternalLink,
  FileText,
  KeyRound,
  LayoutDashboard,
  LoaderCircle,
  PencilLine,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ImageCaptureModal } from "../components/ImageCaptureModal";
import { demoSnapshot, demoStats } from "../data/demo";
import { formatCurrency } from "../domain/cart";
import type { Product } from "../domain/types";
import {
  saveAiProvider,
  testAiProvider,
  uploadPdfInChunks,
  createDirectory,
  createLook,
  deleteLook,
  deleteSourceDocument,
  getImportStatus,
  listDirectories,
  listAiProviders,
  listSourceDocuments,
  reprocessSourceDocument,
  sourceDocumentFileUrl,
  updateDirectory,
  uploadDirectoryLogo,
  deleteDirectoryLogo,
  getDirectoryReview,
  updateProduct,
  uploadProductSwatch,
  updateLook,
  replaceLookImage,
  replaceProductImage,
  exportDirectoryUrl,
  publishDirectory,
  resolveReviewIssue,
  getAdminSession,
  adminLogout,
  changeAdminPassword,
  listAdminSessions,
  revokeAdminSession,
  type AdminSessionItem,
  type AdminUser,
  type AiProviderInput,
  type AiProviderView,
  type DirectorySummary,
  type SourceDocumentSummary,
  type ReviewIssue,
} from "../lib/api";
import { LogoMark } from "../components/LogoMark";
import {
  calculateImportProgress,
  pollImportJob,
  type ImportJobStatus,
} from "../lib/importPolling";
import {
  ingestPdfInBrowser,
  inspectPdfPreflight,
  type PdfPreflightSummary,
} from "../lib/pdfIngest";

type Tab = "overview" | "import" | "review" | "settings";
type ReviewSection = "looks" | "products" | "documents" | "issues";
const DEMO_MODE = import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== "false";
const DEMO_REVIEW_PUBLISHED_KEY = "lookbook-admin:demo-review-published:v1";
const DEMO_AI_PROVIDER_KEY = "lookbook-admin:demo-ai-provider:v1";

const demoReviewIssues: ReviewIssue[] = [
  {
    id: "demo-1",
    pageNumber: 18,
    productCode: "Q66BK8138",
    field: "price",
    severity: "warning",
    message: "价格字段来自低置信度 OCR，请确认。",
    resolved: false,
  },
  {
    id: "demo-2",
    pageNumber: 18,
    productCode: "Y66BM8395",
    field: "image",
    severity: "warning",
    message: "本套第 2 个货号缺少独立商品图。",
    resolved: false,
  },
  {
    id: "demo-3",
    pageNumber: 18,
    productCode: "V66BL8252",
    field: "fabric",
    severity: "warning",
    message: "面料成分较短，请核对是否识别完整。",
    resolved: false,
  },
];

function hasPublishedDemoReview() {
  try {
    return window.localStorage.getItem(DEMO_REVIEW_PUBLISHED_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberPublishedDemoReview() {
  try {
    window.localStorage.setItem(DEMO_REVIEW_PUBLISHED_KEY, "1");
  } catch {
    // 浏览器禁用本地存储时仍保持当前页面内的清除状态。
  }
}

function readDemoAiProvider(): AiProviderInput | null {
  try {
    const raw = window.sessionStorage.getItem(DEMO_AI_PROVIDER_KEY);
    return raw ? (JSON.parse(raw) as AiProviderInput) : null;
  } catch {
    return null;
  }
}

function rememberDemoAiProvider(provider: AiProviderInput) {
  try {
    window.sessionStorage.setItem(DEMO_AI_PROVIDER_KEY, JSON.stringify(provider));
  } catch {
    // 浏览器禁用会话存储时仍保留当前页面中的开发配置。
  }
}

const tabs: { id: Tab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "overview", label: "概览", icon: LayoutDashboard },
  { id: "import", label: "导入 PDF", icon: CloudUpload },
  { id: "review", label: "校对内容", icon: PencilLine },
  { id: "settings", label: "设置", icon: Settings2 },
];

export function AdminPage() {
  const [tab, setTab] = useState<Tab>("overview");
  const [reviewSection, setReviewSection] = useState<ReviewSection>("looks");
  const [reviewIssueCount, setReviewIssueCount] = useState(() =>
    DEMO_MODE && !hasPublishedDemoReview() ? demoStats.reviewIssues : 0,
  );
  const [selectedDirectoryId, setSelectedDirectoryId] = useState<string>(
    DEMO_MODE ? "demo-directory" : "",
  );
  const [directories, setDirectories] = useState<DirectorySummary[]>(
    DEMO_MODE
      ? [
          {
            id: "demo-directory",
            name: demoSnapshot.title,
            brand: demoSnapshot.brand,
            logoUrl: demoSnapshot.logoUrl,
            coverImageUrl: demoSnapshot.looks[0]?.imageUrl,
            season: demoSnapshot.season,
            lookCount: 105,
            productCount: 169,
            reviewIssueCount: !hasPublishedDemoReview() ? demoStats.reviewIssues : 0,
            status: "published",
            shareSlug: demoSnapshot.slug,
            documentCount: 1,
            updatedAt: new Date().toISOString(),
          },
        ]
      : [],
  );

  const activeDirectory =
    directories.find((item) => item.id === selectedDirectoryId) ?? directories[0];
  const activeDirectoryId = activeDirectory?.id;
  const activeIssueCount = activeDirectory
    ? activeDirectory.id === "demo-directory"
      ? reviewIssueCount
      : (activeDirectory.reviewIssueCount ?? 0)
    : 0;

  const handleIssueCountChange = useCallback(
    (count: number) => {
      setReviewIssueCount((prev) => (prev === count ? prev : count));
      if (!activeDirectoryId) return;
      setDirectories((current) => {
        const target = current.find((item) => item.id === activeDirectoryId);
        if (!target || target.reviewIssueCount === count) return current;
        return current.map((item) =>
          item.id === activeDirectoryId ? { ...item, reviewIssueCount: count } : item,
        );
      });
    },
    [activeDirectoryId],
  );

  async function refreshDirectories() {
    try {
      const next = await listDirectories();
      setDirectories(next);
      setSelectedDirectoryId((current) =>
        next.some((item) => item.id === current) ? current : (next[0]?.id ?? ""),
      );
    } catch {
      if (!DEMO_MODE) setDirectories([]);
    }
  }

  useEffect(() => {
    document.title = "穿搭手册管理工作台";
    void refreshDirectories();
  }, []);

  async function handleCreateDirectory(input: {
    name: string;
    brand: string;
    season: string;
    description: string;
    logoFile?: File | null;
  }) {
    const { logoFile, ...payload } = input;
    try {
      let created = await createDirectory(payload);
      if (logoFile) {
        created = await uploadDirectoryLogo(created.id, logoFile);
      }
      setDirectories((current) => [created, ...current]);
      setSelectedDirectoryId(created.id);
      return created;
    } catch (error) {
      if (!DEMO_MODE) {
        throw error instanceof Error ? error : new Error("创建目录失败，请重试");
      }
      const created: DirectorySummary = {
        id: `local-${Date.now()}`,
        ...payload,
        status: "draft",
        shareSlug: `draft-${Date.now().toString(36)}`,
        documentCount: 0,
        lookCount: 0,
        productCount: 0,
        reviewIssueCount: 0,
        updatedAt: new Date().toISOString(),
      };
      setDirectories((current) => [created, ...current]);
      setSelectedDirectoryId(created.id);
      return created;
    }
  }

  async function handleUpdateDirectory(
    id: string,
    input: {
      name: string;
      brand: string;
      season: string;
      description: string;
      logoFile?: File | null;
      removeLogo?: boolean;
    },
  ) {
    const { logoFile, removeLogo, ...payload } = input;
    try {
      let updated = await updateDirectory(id, payload);
      if (logoFile) {
        updated = await uploadDirectoryLogo(id, logoFile);
      } else if (removeLogo) {
        updated = await deleteDirectoryLogo(id);
      }
      setDirectories((current) => current.map((item) => (item.id === id ? updated : item)));
      return updated;
    } catch (error) {
      if (!DEMO_MODE) {
        throw error instanceof Error ? error : new Error("更新目录失败，请重试");
      }
      const updated = {
        ...directories.find((item) => item.id === id)!,
        ...payload,
        ...(removeLogo ? { logoUrl: undefined } : {}),
        updatedAt: new Date().toISOString(),
      };
      setDirectories((current) => current.map((item) => (item.id === id ? updated : item)));
      return updated;
    }
  }

  function tabLabel(item: (typeof tabs)[number]) {
    return item.id === "review" && activeIssueCount === 0 ? "内容查看" : item.label;
  }

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <Link className="admin-brand" to="/">
          <LogoMark />
          <span>STUDIO</span>
        </Link>
        <nav>
          {tabs.map((item) => {
            const Icon = item.icon;
            const label = tabLabel(item);
            return (
              <button
                key={item.id}
                className={tab === item.id ? "admin-nav-item is-active" : "admin-nav-item"}
                onClick={() => setTab(item.id)}
              >
                <Icon size={18} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
        <div className="admin-sidebar__foot">
          <span className="status-dot" />
          独立云部署版
          <small>内容工作台 · 本地持久化存储</small>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <div>
            <p className="eyebrow">内容工作台</p>
            <h1>
              {tab === "review" && activeIssueCount === 0
                ? "内容查看"
                : tabs.find((item) => item.id === tab)?.label}
            </h1>
          </div>
          <div className="admin-topbar__actions">
            <button
              className="icon-button"
              aria-label="刷新"
              onClick={() => void refreshDirectories()}
            >
              <RefreshCw size={18} />
            </button>
            <span className="admin-avatar">管</span>
          </div>
        </header>

        {tab === "overview" && (
          <AdminOverview
            directories={directories}
            selectedDirectoryId={activeDirectory?.id ?? ""}
            onSelectDirectory={setSelectedDirectoryId}
            onNewImport={() => setTab("import")}
            onCreateDirectory={handleCreateDirectory}
            onUpdateDirectory={handleUpdateDirectory}
            reviewIssueCount={activeIssueCount}
            onOpenReview={(section) => {
              setReviewSection(section);
              setTab("review");
            }}
          />
        )}
        {tab === "import" && (
          <AdminImport
            directories={directories}
            selectedDirectoryId={activeDirectory?.id}
            onSelectDirectory={setSelectedDirectoryId}
            onDirectoriesChanged={refreshDirectories}
          />
        )}
        {tab === "review" && (
          <AdminReview
            directoryId={activeDirectory?.id ?? "demo-directory"}
            documentCount={activeDirectory?.documentCount ?? 0}
            section={reviewSection}
            onSectionChange={setReviewSection}
            onIssueCountChange={handleIssueCountChange}
            onDirectoriesChanged={refreshDirectories}
          />
        )}
        {tab === "settings" && <AdminSettings />}
      </main>

      <nav className="admin-mobile-nav">
        {tabs.map((item) => {
          const Icon = item.icon;
          const label = tabLabel(item);
          return (
            <button
              key={item.id}
              className={tab === item.id ? "is-active" : ""}
              onClick={() => setTab(item.id)}
            >
              <Icon size={19} />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

function AdminOverview({
  directories,
  selectedDirectoryId,
  onSelectDirectory,
  onNewImport,
  onCreateDirectory,
  onUpdateDirectory,
  reviewIssueCount,
  onOpenReview,
}: {
  directories: DirectorySummary[];
  selectedDirectoryId: string;
  onSelectDirectory: (id: string) => void;
  onNewImport: () => void;
  onCreateDirectory: (input: {
    name: string;
    brand: string;
    season: string;
    description: string;
    logoFile?: File | null;
  }) => Promise<DirectorySummary>;
  onUpdateDirectory: (
    id: string,
    input: {
      name: string;
      brand: string;
      season: string;
      description: string;
      logoFile?: File | null;
      removeLogo?: boolean;
    },
  ) => Promise<DirectorySummary>;
  reviewIssueCount: number;
  onOpenReview: (section: ReviewSection) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [newDirectory, setNewDirectory] = useState({
    name: "",
    brand: "",
    season: "",
    description: "",
  });
  const primary = directories.find((item) => item.id === selectedDirectoryId) ?? directories[0];
  const showDemoStats = DEMO_MODE && primary?.id === "demo-directory";

  async function handleCopyShareLink(slug: string) {
    const shareUrl = `${window.location.origin}/s/${slug}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = shareUrl;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    setCopiedSlug(slug);
    window.setTimeout(() => {
      setCopiedSlug((current) => (current === slug ? null : current));
    }, 2000);
  }

  const [directoryError, setDirectoryError] = useState("");
  const [directorySaving, setDirectorySaving] = useState(false);

  async function submitDirectory(event: React.FormEvent) {
    event.preventDefault();
    if (!newDirectory.name.trim()) {
      setDirectoryError("请填写目录名称");
      return;
    }
    setDirectoryError("");
    setDirectorySaving(true);
    try {
      await onCreateDirectory({ ...newDirectory, logoFile });
      setNewDirectory({ name: "", brand: "", season: "", description: "" });
      setLogoFile(null);
      setRemoveLogo(false);
      setCreating(false);
    } catch (error) {
      setDirectoryError(
        error instanceof Error ? error.message : "创建目录失败，请检查登录状态或网络后重试",
      );
    } finally {
      setDirectorySaving(false);
    }
  }

  async function submitEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!editingId || !newDirectory.name.trim()) {
      setDirectoryError("请填写目录名称");
      return;
    }
    setDirectoryError("");
    setDirectorySaving(true);
    try {
      await onUpdateDirectory(editingId, { ...newDirectory, logoFile, removeLogo });
      setNewDirectory({ name: "", brand: "", season: "", description: "" });
      setLogoFile(null);
      setRemoveLogo(false);
      setEditingId(null);
    } catch (error) {
      setDirectoryError(
        error instanceof Error ? error.message : "保存目录失败，请检查登录状态或网络后重试",
      );
    } finally {
      setDirectorySaving(false);
    }
  }

  return (
    <div className="admin-content">
      <section className="admin-hero">
        <div>
          <p className="eyebrow">当前目录</p>
          <h2 className="admin-hero__title">
            {primary ? (
              <>
                {primary.brand ? (
                  <span className="admin-hero__brand-pill">{primary.brand}</span>
                ) : null}
                <span>{primary.name}</span>
              </>
            ) : (
              "还没有内容目录"
            )}
          </h2>
          <p>
            {primary
              ? "上传 PDF 后会自动拆分穿搭、商品与色卡，并合并到当前目录。"
              : "先创建一个品牌季节目录，再上传第一份 PDF。"}
          </p>
        </div>
        <div className="admin-hero__actions">
          {primary && (
            <>
              {primary.status === "published" ? (
                <Link
                  className="secondary-button"
                  to={`/s/${primary.shareSlug}`}
                  target="_blank"
                >
                  <ExternalLink size={16} />
                  进入分享站
                </Link>
              ) : (
                <button
                  type="button"
                  className="secondary-button"
                  disabled
                  title="目录发布后可进入分享站"
                >
                  <ExternalLink size={16} />
                  进入分享站
                </button>
              )}
              <button
                type="button"
                className="secondary-button"
                onClick={() => void handleCopyShareLink(primary.shareSlug)}
              >
                {copiedSlug === primary.shareSlug ? <Check size={16} /> : <Copy size={16} />}
                {copiedSlug === primary.shareSlug ? "已复制链接" : "复制链接"}
              </button>
            </>
          )}
          <button className="primary-button" onClick={onNewImport}>
            <Plus size={16} />
            补充 PDF
          </button>
        </div>
      </section>

      <section className="admin-stats">
        <Stat
          label="穿搭"
          value={
            primary?.lookCount != null
              ? String(primary.lookCount)
              : showDemoStats
                ? String(demoStats.looks)
                : "—"
          }
          note={showDemoStats || (primary?.lookCount ?? 0) > 0 ? "已关联" : "等待导入"}
          icon={BookOpen}
          onClick={() => onOpenReview("looks")}
          actionLabel="查看穿搭"
        />
        <Stat
          label="商品"
          value={
            primary?.productCount != null
              ? String(primary.productCount)
              : showDemoStats
                ? String(demoStats.products)
                : "—"
          }
          note={showDemoStats || (primary?.productCount ?? 0) > 0 ? "唯一货号" : "等待导入"}
          icon={Database}
          onClick={() => onOpenReview("products")}
          actionLabel="查看商品"
        />
        <Stat
          label="PDF"
          value={showDemoStats ? String(demoStats.documents) : String(primary?.documentCount ?? 0)}
          note="本季资料"
          icon={FileText}
          onClick={() => onOpenReview("documents")}
          actionLabel="查看 PDF"
        />
        <Stat
          label="待校对"
          value={String(reviewIssueCount)}
          note={
            showDemoStats || (primary?.documentCount ?? 0) > 0
              ? reviewIssueCount > 0
                ? "均可处理"
                : "已全部清零"
              : "导入后生成"
          }
          icon={CircleAlert}
          onClick={() => onOpenReview("issues")}
          actionLabel="查看待校对"
        />
      </section>

      <section className="admin-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">目录管理</p>
            <h3>品牌与季节</h3>
          </div>
          <button
            className="text-button"
            onClick={() => {
              setEditingId(null);
              setLogoFile(null);
              setRemoveLogo(false);
              setNewDirectory({ name: "", brand: "", season: "", description: "" });
              setCreating((value) => !value);
            }}
          >
            <Plus size={15} /> 新建目录
          </button>
        </div>
        {(creating || editingId) && (
          <form
            className="directory-create-form"
            onSubmit={editingId ? submitEdit : submitDirectory}
          >
            <label>
              目录名称
              <input
                autoFocus
                value={newDirectory.name}
                placeholder="例如：2027 春季穿搭手册"
                onChange={(event) =>
                  setNewDirectory({ ...newDirectory, name: event.target.value })
                }
              />
            </label>
            <label>
              品牌
              <input
                value={newDirectory.brand}
                onChange={(event) =>
                  setNewDirectory({ ...newDirectory, brand: event.target.value })
                }
              />
            </label>
            <label>
              季节
              <input
                value={newDirectory.season}
                placeholder="SPRING 2027"
                onChange={(event) =>
                  setNewDirectory({ ...newDirectory, season: event.target.value })
                }
              />
            </label>
            <label>
              分享页品牌图标
              <input
                id="directory-logo-upload"
                className="sr-only-file-input"
                type="file"
                accept="image/png,image/webp,image/jpeg,image/svg+xml"
                onChange={(event) => {
                  setLogoFile(event.target.files?.[0] ?? null);
                  setRemoveLogo(false);
                }}
              />
              <label className="admin-file-trigger" htmlFor="directory-logo-upload">
                <CloudUpload size={14} />
                <span>{logoFile ? logoFile.name : "选择品牌图标文件"}</span>
              </label>
            </label>
            {editingId && directories.find((item) => item.id === editingId)?.logoUrl && (
              <label style={{ flexDirection: "row", alignItems: "center", gap: "6px" }}>
                <input
                  type="checkbox"
                  checked={removeLogo}
                  onChange={(event) => {
                    setRemoveLogo(event.target.checked);
                    if (event.target.checked) setLogoFile(null);
                  }}
                />
                清除当前图标
              </label>
            )}
            {directoryError && <div className="error-banner">{directoryError}</div>}
            <button className="primary-button" type="submit" disabled={directorySaving}>
              {directorySaving ? "保存中..." : editingId ? "保存" : "创建"}
            </button>
          </form>
        )}
        <div className="directory-list">
          {directories.length === 0 && (
            <div className="admin-empty-row">
              <p>还没有目录。点击“新建目录”开始。</p>
            </div>
          )}
          {directories.map((directory) => {
            const isSelected = primary?.id === directory.id;
            const coverUrl =
              directory.coverImageUrl ||
              (DEMO_MODE && directory.id === "demo-directory"
                ? demoSnapshot.looks[0]?.imageUrl
                : undefined);
            return (
              <div
                className={`directory-row ${isSelected ? "is-selected" : ""}`}
                key={directory.id}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                onClick={() => onSelectDirectory(directory.id)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelectDirectory(directory.id);
                  }
                }}
              >
                <div className="directory-cover">
                  {coverUrl ? (
                    <img src={coverUrl} alt={`${directory.name} 封面`} />
                  ) : (
                    <div className="directory-cover__empty">{directory.brand || "暂无封面"}</div>
                  )}
                </div>
                <div className="directory-copy">
                  <div className="directory-copy__title">
                    {directory.logoUrl && (
                      <img
                        className="directory-brand-logo"
                        src={directory.logoUrl}
                        alt={`${directory.brand} 品牌 Logo`}
                      />
                    )}
                    <h4>{directory.name}</h4>
                    {isSelected && <span className="status-pill">当前选中</span>}
                    <span
                      className={
                        directory.status === "published"
                          ? "status-pill status-pill--published"
                          : "status-pill status-pill--review"
                      }
                    >
                      {directory.status === "published"
                        ? "已发布"
                        : directory.status === "failed"
                          ? "处理失败"
                          : directory.status === "processing"
                            ? "处理中"
                            : "草稿"}
                    </span>
                  </div>
                  <div className="directory-meta">
                    <span>{directory.documentCount} 份 PDF</span>
                    <span>{directory.lookCount ?? 0} 套穿搭</span>
                    <span>{directory.productCount ?? 0} 件商品</span>
                    {!directory.logoUrl && <span>{directory.brand || "未设置品牌"}</span>}
                    <span>{directory.season || "未设置季节"}</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="round-control"
                  aria-label="编辑目录"
                  onClick={(event) => {
                    event.stopPropagation();
                    setEditingId(directory.id);
                    setCreating(false);
                    setLogoFile(null);
                    setRemoveLogo(false);
                    setNewDirectory({
                      name: directory.name,
                      brand: directory.brand,
                      season: directory.season,
                      description: directory.description ?? "",
                    });
                  }}
                >
                  <PencilLine size={16} />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section className="admin-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">最近任务</p>
            <h3>自动裂变记录</h3>
          </div>
          <button
            className="text-button panel-toggle"
            aria-expanded={timelineOpen}
            onClick={() => setTimelineOpen((current) => !current)}
          >
            {timelineOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            {timelineOpen ? "收起记录" : "展开记录"}
          </button>
        </div>
        {timelineOpen && (
          <div className="timeline">
            <TimelineItem title="26 秋冬补充手册.pdf" meta="169 个货号 · 3 个提示" done />
            <TimelineItem title="26 秋季穿搭手册.pdf" meta="84 页 · 105 套穿搭" done />
            <TimelineItem title="陈列说明页已自动排除" meta="第 75、82、83 页" done />
          </div>
        )}
      </section>
    </div>
  );
}

function Stat({
  label,
  value,
  note,
  icon: Icon,
  onClick,
  actionLabel,
}: {
  label: string;
  value: string;
  note: string;
  icon: typeof BookOpen;
  onClick?: () => void;
  actionLabel?: string;
}) {
  const content = (
    <>
      <Icon size={18} />
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
      {onClick && <em className="admin-stat__action">查看</em>}
    </>
  );

  return onClick ? (
    <button
      type="button"
      className="admin-stat admin-stat--action"
      onClick={onClick}
      aria-label={actionLabel}
    >
      {content}
    </button>
  ) : (
    <article className="admin-stat">{content}</article>
  );
}

function TimelineItem({ title, meta, done }: { title: string; meta: string; done: boolean }) {
  return (
    <div className="timeline-item">
      <span className={done ? "timeline-item__mark is-done" : "timeline-item__mark"}>
        {done ? <Check size={14} /> : <LoaderCircle size={14} />}
      </span>
      <div>
        <strong>{title}</strong>
        <p>{meta}</p>
      </div>
      <time>今天</time>
    </div>
  );
}

export function AdminImport({
  directories,
  selectedDirectoryId,
  onSelectDirectory,
  onDirectoriesChanged,
}: {
  directories: DirectorySummary[];
  selectedDirectoryId?: string;
  onSelectDirectory?: (id: string) => void;
  onDirectoriesChanged: () => Promise<void>;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preflight, setPreflight] = useState<PdfPreflightSummary | null>(null);
  const [directoryId, setDirectoryId] = useState(
    selectedDirectoryId || directories[0]?.id || "",
  );
  const [documents, setDocuments] = useState<SourceDocumentSummary[]>([]);
  const [activeProvider, setActiveProvider] = useState<AiProviderView | null>(null);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState<"idle" | "uploading" | "processing" | "error">("idle");
  const [message, setMessage] = useState("");
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const pollControllerRef = useRef<AbortController | null>(null);
  const pollingJobIdRef = useRef<string | null>(null);

  async function refreshDocuments(targetDirectoryId = directoryId) {
    if (!targetDirectoryId || targetDirectoryId === "demo-directory") {
      setDocuments([]);
      return;
    }
    try {
      setDocuments(await listSourceDocuments(targetDirectoryId));
    } catch {
      setDocuments([]);
    }
  }

  function updateProgress(job: ImportJobStatus) {
    if (job.status === "failed") return;
    setProgress(calculateImportProgress(job));
  }

  function startJobPolling(
    jobId: string,
    initial?: Pick<
      ImportJobStatus,
      "status" | "processedPages" | "totalPages" | "checkpointLabel"
    >,
  ) {
    pollControllerRef.current?.abort();
    const controller = new AbortController();
    pollControllerRef.current = controller;
    pollingJobIdRef.current = jobId;
    setStatus("processing");
    if (initial) setProgress(calculateImportProgress(initial));
    setMessage(
      initial?.checkpointLabel
        ? `后台任务将从“${initial.checkpointLabel}”继续；现在可以切换到其他页面。`
        : "PDF 已上传完成，后台会继续分析；现在可以切换到其他页面。",
    );

    void pollImportJob(jobId, {
      load: getImportStatus,
      signal: controller.signal,
      onUpdate: (job) => {
        updateProgress(job);
        if (job.status === "failed") {
          setStatus("error");
          setMessage(job.message || "后台解析失败，可在下方重新处理。");
        }
      },
    })
      .then(async (job) => {
        if (job.status === "review") {
          setStatus("idle");
          setProgress(100);
          setMessage(
            `PDF 处理完成，共 ${job.totalPages} 页，已生成可校对内容。`,
          );
        } else {
          setStatus("error");
          setMessage(job.message || "PDF 处理失败。");
        }
        pollingJobIdRef.current = null;
        await Promise.all([refreshDocuments(), onDirectoriesChanged()]);
      })
      .catch((error) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        pollingJobIdRef.current = null;
        setStatus("error");
        setMessage(error instanceof Error ? error.message : "无法获取后台任务状态。");
      });
  }

  async function reprocess(document: SourceDocumentSummary) {
    try {
      setStatus("processing");
      setProgress(
        document.latestJob
          ? calculateImportProgress({
              status:
                document.latestJob.status === "processing"
                  ? "processing"
                  : "queued",
              processedPages: document.latestJob.processedPages,
              totalPages: document.latestJob.totalPages,
            })
          : 92,
      );
      setMessage(
        document.latestJob?.checkpointLabel
          ? `正在从“${document.latestJob.checkpointLabel}”继续处理。`
          : "已重新提交后台处理。",
      );
      const result = await reprocessSourceDocument(document.id);
      await refreshDocuments();
      startJobPolling(result.jobId, {
        status: "queued",
        processedPages: Math.max(0, (result.resumePage ?? 1) - 1),
        totalPages: document.latestJob?.totalPages ?? document.pageCount,
        checkpointLabel: result.checkpointLabel,
      });
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "重新处理失败。");
    }
  }

  async function deleteDocument(document: SourceDocumentSummary) {
    setDeletingId(document.id);
    try {
      const result = await deleteSourceDocument(document.id);
      setDeleteConfirmId(null);
      setDocuments((current) => current.filter((item) => item.id !== document.id));
      setMessage(
        result.cleanupWarnings.length
          ? `PDF 数据已删除；${result.cleanupWarnings.join("；")}`
          : "PDF 及其识别结果已删除，可以重新上传并完整处理。",
      );
      await Promise.all([refreshDocuments(), onDirectoriesChanged()]);
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error ? error.message : "删除 PDF 失败。");
    } finally {
      setDeletingId(null);
    }
  }

  useEffect(() => {
    if (selectedDirectoryId && directories.some((item) => item.id === selectedDirectoryId)) {
      setDirectoryId(selectedDirectoryId);
      return;
    }
    if (!directoryId && directories[0]?.id) setDirectoryId(directories[0].id);
  }, [directories, directoryId, selectedDirectoryId]);

  useEffect(() => {
    void refreshDocuments();
    return () => pollControllerRef.current?.abort();
  }, [directoryId]);

  useEffect(() => {
    let mounted = true;
    void listAiProviders()
      .then((list) => {
        if (!mounted) return;
        const configured =
          list.find((item) => item.enabled && item.keyHint) ??
          list.find((item) => item.keyHint) ??
          null;
        setActiveProvider(configured);
      })
      .catch(() => {
        if (mounted) setActiveProvider(null);
      });
    return () => {
      mounted = false;
    };
  }, []);

  function selectPdfFile(nextFile: File | null) {
    setFile(nextFile);
    setPreflight(null);
    if (!nextFile) return;
    void inspectPdfPreflight(nextFile)
      .then((summary) => setPreflight(summary))
      .catch(() => setPreflight(null));
  }

  async function startUpload() {
    if (!file) return;
    setStatus("uploading");
    setProgress(1);
    setMessage("");
    try {
      const result = await ingestPdfInBrowser({
        file,
        directoryId,
        onProgress: (info) => {
          setProgress(info.percent);
          setMessage(info.message);
          setStatus(info.percent < 30 ? "uploading" : "processing");
        },
      });
      setPreflight(result.preflight);
      setStatus("idle");
      setProgress(100);
      setMessage(
        `导入完成，共解析 ${result.preflight.totalPages} 页，可前往「内容查看」校对并发布。`,
      );
      await Promise.all([refreshDocuments(), onDirectoriesChanged()]);
    } catch (error) {
      setStatus("error");
      const detail = error instanceof Error ? error.message : "上传或解析中断";
      setMessage(
        DEMO_MODE && directoryId === "demo-directory"
          ? `${detail}（当前为本地演示目录，不会上传真实文件）。`
          : `解析或上传中断：${detail}。请保持页面在前台并检查网络后重试；若下方已生成中断记录，可先删除再重新上传。`,
      );
      await refreshDocuments().catch(() => undefined);
    }
  }

  return (
    <div className="admin-content admin-content--narrow">
      <section className="upload-intro">
        <p className="eyebrow">自动裂变</p>
        <h2>上传品牌季刊</h2>
        <p>
          穿搭页、商品页、货号和色卡会自动拆分。中文资料先走低成本 OCR，异常页才会调用视觉模型。
        </p>
      </section>

      <div
        className={file ? "upload-zone has-file" : "upload-zone"}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const nextFile = event.dataTransfer.files[0];
          if (nextFile?.type === "application/pdf") selectPdfFile(nextFile);
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf"
          hidden
          onChange={(event) => selectPdfFile(event.target.files?.[0] ?? null)}
        />
        {file ? (
          <>
            <FileText size={32} />
            <h3>{file.name}</h3>
            <p>{(file.size / 1024 / 1024).toFixed(1)} MB · 最多 100MB</p>
            <button className="text-button" onClick={() => inputRef.current?.click()}>
              更换文件
            </button>
          </>
        ) : (
          <>
            <CloudUpload size={34} />
            <h3>将 PDF 拖到这里</h3>
            <p>或从手机相册、文件中选择。单个 PDF 最大约 100MB。</p>
            <button className="secondary-button" onClick={() => inputRef.current?.click()}>
              选择 PDF
            </button>
          </>
        )}
      </div>

      {file && (
        <section className="import-settings">
          <div>
            <span>目标目录</span>
            <select
              value={directoryId}
              onChange={(event) => {
                setDirectoryId(event.target.value);
                onSelectDirectory?.(event.target.value);
              }}
              aria-label="目标目录"
            >
              {directories.map((directory) => (
                <option value={directory.id} key={directory.id}>
                  {directory.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <span>识别策略</span>
            <strong>
              {activeProvider?.ocrMode === "vision"
                ? "视觉模型优先 · 异常页兜底"
                : activeProvider?.ocrMode === "disabled"
                  ? "仅本地矢量解析（已关闭视觉模型）"
                  : "本地矢量解析优先 · 视觉模型兜底"}
            </strong>
          </div>
          <div>
            <span>当前模型配置</span>
            <strong>
              {activeProvider?.keyHint
                ? `${activeProvider.label} · ${activeProvider.model}${
                    activeProvider.lastTestedAt ? "（已验证）" : "（已配置）"
                  }`
                : "Cloudflare Workers AI 免费视觉兜底（未配置外部模型）"}
            </strong>
          </div>
          {preflight && (
            <div>
              <span>3秒本地预检</span>
              <strong>
                {(() => {
                  const parts: string[] = [`共 ${preflight.totalPages} 页`];
                  const layoutParts: string[] = [];
                  if (preflight.counts.separate_look > 0) {
                    layoutParts.push(`穿搭页 ${preflight.counts.separate_look}`);
                  }
                  if (preflight.counts.separate_catalog > 0) {
                    layoutParts.push(`商品目录页 ${preflight.counts.separate_catalog}`);
                  }
                  if (preflight.counts.hybrid_spread > 0) {
                    layoutParts.push(`混排页 ${preflight.counts.hybrid_spread}`);
                  }
                  const miscPages = preflight.counts.cover + preflight.counts.guide;
                  if (miscPages > 0) {
                    layoutParts.push(`封面/导览 ${miscPages}`);
                  }
                  if (layoutParts.length > 0) parts.push(layoutParts.join(" / "));
                  parts.push(
                    preflight.estimatedAiPages > 0
                      ? `需视觉识别 ${preflight.estimatedAiPages} 页`
                      : "矢量文字版 · 本地精确解析（无需消耗视觉额度）",
                  );
                  if (preflight.sampleCodes.length > 0) {
                    parts.push(`样例货号：${preflight.sampleCodes.slice(0, 4).join("、")}`);
                  }
                  return parts.join(" · ");
                })()}
              </strong>
            </div>
          )}
        </section>
      )}

      {(status === "uploading" || status === "processing") && (
        <section className="processing-card">
          <div className="processing-card__heading">
            <LoaderCircle size={18} className="spin" />
            <strong>{status === "uploading" ? "正在分片上传 PDF" : "正在逐页解析与上传图片"}</strong>
            <span>{progress}%</span>
          </div>
          <div className="progress-track">
            <i style={{ width: `${progress}%` }} />
          </div>
          <p>
            {status === "processing"
              ? "解析在浏览器当前标签页进行，请保持页面在前台直到 100% 完成。"
              : "每片约 4MB，已开启断网自动重试，请保持页面开启。"}
          </p>
        </section>
      )}

      {message && (
        <p className={status === "error" ? "inline-message is-error" : "inline-message"}>
          {message}
        </p>
      )}

      {documents.length > 0 && (
        <section className="document-review-panel">
          <div className="document-review-panel__heading">
            <p className="eyebrow">最近上传</p>
            <h3>PDF 与导入记录</h3>
            <p>解析在浏览器前台逐页执行；若曾因断网或切页中断，可直接删除旧记录后重新上传。</p>
          </div>
          <div className="document-review-list">
            {documents.map((document) => {
              const job = document.latestJob;
              const isActivelyRunning = status === "uploading" || status === "processing";
              const isStaleInterrupted =
                !isActivelyRunning &&
                (job?.status === "processing" || job?.status === "queued");
              const jobLabel =
                job?.status === "review"
                  ? "处理完成"
                  : job?.status === "failed"
                    ? "处理失败"
                    : isStaleInterrupted
                      ? `解析中断 ${job?.processedPages ?? 0}/${job?.totalPages || "?"} 页（可删除重传）`
                      : job?.status === "processing"
                        ? `处理中 ${job.processedPages}/${job.totalPages || "?"} 页`
                        : job?.status === "queued"
                          ? "等待处理"
                          : "已上传";
              const checkpointLabel =
                job?.checkpointLabel &&
                job.status !== "review" &&
                job.status !== "failed" &&
                !isStaleInterrupted
                  ? ` · ${job.checkpointLabel}`
                  : "";
              return (
                <article className="document-review-card" key={document.id}>
                  <FileText size={22} />
                  <div>
                    <strong>{document.fileName}</strong>
                    <span>
                      {(document.byteSize / 1024 / 1024).toFixed(1)} MB
                      {document.pageCount > 0 ? ` · ${document.pageCount} 页` : ""}
                      {` · ${jobLabel}${checkpointLabel}`}
                    </span>
                    {job?.message && <span>{job.message}</span>}
                  </div>
                  <div className="document-review-card__actions">
                    <a
                      className="secondary-button"
                      href={sourceDocumentFileUrl(document.id)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      查看 PDF
                    </a>
                    {(job?.status === "failed" || job?.status === "review") && (
                      <button
                        className="text-button"
                        onClick={() => void reprocess(document)}
                        disabled={isActivelyRunning}
                      >
                        重新处理
                      </button>
                    )}
                    <button
                      className="text-button text-button--danger"
                      onClick={() => setDeleteConfirmId(document.id)}
                      disabled={deletingId === document.id || isActivelyRunning}
                    >
                      删除 PDF
                    </button>
                  </div>
                  {deleteConfirmId === document.id && (
                    <div className="document-delete-confirm" role="alert">
                      <p>
                        删除后，这份 PDF 的穿搭、商品、校对提示和检查点都会清空。
                        此操作无法撤销，之后可以重新上传完整处理。
                      </p>
                      <div>
                        <button
                          className="secondary-button"
                          onClick={() => setDeleteConfirmId(null)}
                          disabled={deletingId === document.id}
                        >
                          取消
                        </button>
                        <button
                          className="primary-button primary-button--danger"
                          onClick={() => void deleteDocument(document)}
                          disabled={deletingId === document.id}
                        >
                          {deletingId === document.id ? "正在删除" : "确认删除"}
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      <button
        className="primary-button primary-button--wide"
        disabled={!file || !directoryId || status === "uploading" || status === "processing"}
        onClick={startUpload}
      >
        {!directoryId
          ? "请先创建目录"
          : status === "processing"
            ? "正在识别"
            : "上传并开始自动裂变"}
      </button>
    </div>
  );
}

function createSolidSwatchDataUrl(hex: string) {
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${hex}"/></svg>`,
  )}`;
}

async function createSolidSwatchBlob(hex: string): Promise<Blob | null> {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = hex;
    ctx.fillRect(0, 0, 64, 64);
    return await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), "image/png"),
    );
  } catch {
    return null;
  }
}

function AdminReview({
  directoryId,
  documentCount,
  section,
  onSectionChange,
  onIssueCountChange,
  onDirectoriesChanged,
}: {
  directoryId: string;
  documentCount: number;
  section: ReviewSection;
  onSectionChange: (section: ReviewSection) => void;
  onIssueCountChange: (count: number) => void;
  onDirectoriesChanged: () => Promise<void>;
}) {
  const [selectedId, setSelectedId] = useState(DEMO_MODE ? demoSnapshot.looks[6].id : "");
  const [looks, setLooks] = useState(DEMO_MODE ? demoSnapshot.looks : []);
  const [products, setProducts] = useState<Product[]>(DEMO_MODE ? demoSnapshot.products : []);
  const [issues, setIssues] = useState<ReviewIssue[]>(() =>
    DEMO_MODE && !hasPublishedDemoReview() ? demoReviewIssues : [],
  );
  const [documents, setDocuments] = useState<SourceDocumentSummary[]>([]);
  const [message, setMessage] = useState("");
  const [editorOpen, setEditorOpen] = useState(false);
  const [productQuery, setProductQuery] = useState("");
  const reduceMotion = useReducedMotion();
  const selectedLook = looks.find((look) => look.id === selectedId) ?? looks[0];
  const selectedLookIndex = Math.max(
    0,
    looks.findIndex((look) => look.id === selectedLook?.id),
  );
  const linked = selectedLook
    ? products.filter((product) => selectedLook.productCodes.includes(product.code))
    : [];
  const selected = linked[0] ?? products[0];
  const [draft, setDraft] = useState<Product | null>(
    DEMO_MODE ? demoSnapshot.products[0] : null,
  );
  const [editingColorId, setEditingColorId] = useState<string | null>(null);
  const [editingColorName, setEditingColorName] = useState("");
  const [addingColor, setAddingColor] = useState(false);
  const [newColorName, setNewColorName] = useState("");
  const [newColorHex, setNewColorHex] = useState("#3b556e");
  const [newColorFile, setNewColorFile] = useState<Blob | null>(null);
  const [newColorPreviewUrl, setNewColorPreviewUrl] = useState<string | null>(null);
  const [swatchBusy, setSwatchBusy] = useState(false);
  const [captureTarget, setCaptureTarget] = useState<
    | null
    | { kind: "product-image" }
    | { kind: "swatch-edit"; colorId: string; colorName: string }
    | { kind: "swatch-new" }
    | { kind: "look-image"; lookId: string }
    | { kind: "look-create" }
  >(null);
  const [addingLook, setAddingLook] = useState(false);
  const [newLookBlob, setNewLookBlob] = useState<Blob | null>(null);
  const [newLookPreviewUrl, setNewLookPreviewUrl] = useState<string | null>(null);
  const [newLookCollection, setNewLookCollection] = useState("");
  const [newLookCodesInput, setNewLookCodesInput] = useState("");
  const [lookActionBusy, setLookActionBusy] = useState(false);
  const productImageInputRef = useRef<HTMLInputElement | null>(null);
  const swatchFileInputRef = useRef<HTMLInputElement | null>(null);
  const unresolvedIssues = issues.filter((issue) => !issue.resolved);
  const currentLookIssues = unresolvedIssues.filter(
    (issue) => issue.pageNumber === selectedLook?.pageNumber,
  );
  const normalizedProductQuery = productQuery.trim().toLowerCase();
  const filteredProducts = normalizedProductQuery
    ? products.filter((product) =>
        product.code.toLowerCase().includes(normalizedProductQuery),
      )
    : products;

  useEffect(() => {
    onIssueCountChange(unresolvedIssues.length);
  }, [onIssueCountChange, unresolvedIssues.length]);

  useEffect(() => {
    setEditingColorId(null);
    setEditingColorName("");
    setAddingColor(false);
    setNewColorName("");
    setNewColorFile(null);
  }, [draft?.id, editorOpen]);

  useEffect(() => {
    if (!directoryId || directoryId === "demo-directory") return;
    void getDirectoryReview(directoryId)
      .then((data) => {
        setLooks(data.looks);
        setSelectedId(data.looks[0]?.id ?? "");
        setProducts(data.products);
        setDraft(data.products[0] ?? null);
        setIssues(data.issues);
      })
      .catch(() => {
        setLooks([]);
        setSelectedId("");
        setProducts([]);
        setDraft(null);
        setIssues([]);
      });
    void listSourceDocuments(directoryId)
      .then(setDocuments)
      .catch(() => setDocuments([]));
  }, [directoryId]);

  useEffect(() => {
    if (!DEMO_MODE || directoryId !== "demo-directory") return;
    const controller = new AbortController();
    void fetch("/demo/generated/catalog.json", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("完整示例目录读取失败");
        return (await response.json()) as {
          looks: typeof looks;
          products: typeof products;
        };
      })
      .then((snapshot) => {
        if (snapshot.looks.length) {
          setLooks(snapshot.looks);
          setSelectedId(snapshot.looks[0].id);
        }
        if (snapshot.products.length) {
          setProducts(snapshot.products);
          const firstLook = snapshot.looks[0];
          setDraft(
            snapshot.products.find((product) =>
              firstLook?.productCodes.includes(product.code),
            ) ?? snapshot.products[0],
          );
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) return;
      });
    return () => controller.abort();
  }, []);

  function chooseLook(id: string, productCode?: string | null) {
    setSelectedId(id);
    setEditorOpen(false);
    const look = looks.find((item) => item.id === id);
    if (!look) return;
    const next =
      (productCode
        ? products.find((product) => product.code === productCode)
        : undefined) ??
      products.find((product) => look.productCodes.includes(product.code)) ??
      products[0];
    if (next) setDraft(next);
  }

  function changeLook(delta: number) {
    if (looks.length < 2) return;
    const nextIndex =
      (selectedLookIndex + delta + looks.length) % looks.length;
    chooseLook(looks[nextIndex].id);
  }

  function openIssue(issue: Pick<ReviewIssue, "pageNumber" | "productCode">) {
    const target = looks.find((look) => look.pageNumber === issue.pageNumber) ?? looks[0];
    if (!target) return;
    chooseLook(target.id, issue.productCode);
    setEditorOpen(true);
    onSectionChange("looks");
  }

  async function handleAddColor() {
    if (!draft) return;
    const trimmed = newColorName.trim();
    if (!trimmed) return;
    let swatchUrl = createSolidSwatchDataUrl(newColorHex);
    if (directoryId !== "demo-directory" && draft.id) {
      setSwatchBusy(true);
      try {
        const blob = newColorFile ?? (await createSolidSwatchBlob(newColorHex));
        if (blob) {
          const uploaded = await uploadProductSwatch(draft.id, blob);
          swatchUrl = uploaded.swatchUrl;
        }
      } catch {
        // Fallback to inline solid swatch preview when offline
      } finally {
        setSwatchBusy(false);
      }
    }
    const nextColor = {
      id: `color-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed,
      swatchUrl,
    };
    setDraft((current) =>
      current ? { ...current, colors: [...current.colors, nextColor] } : current,
    );
    setNewColorName("");
    setNewColorFile(null);
    setNewColorPreviewUrl((prev) => {
      if (prev && prev.startsWith("blob:")) URL.revokeObjectURL(prev);
      return null;
    });
    setAddingColor(false);
  }

  async function handleCaptureConfirm(blob: Blob) {
    if (!captureTarget) return;
    if (captureTarget.kind === "product-image" && draft?.id) {
      if (directoryId === "demo-directory") {
        const localUrl = URL.createObjectURL(blob);
        setProducts((current) =>
          current.map((item) => (item.id === draft.id ? { ...item, imageUrl: localUrl } : item)),
        );
        setDraft((current) => (current ? { ...current, imageUrl: localUrl } : current));
        setMessage("商品主图已替换（演示预览）。");
      } else {
        const res = await replaceProductImage(draft.id, blob);
        setProducts((current) =>
          current.map((item) => (item.id === draft.id ? { ...item, imageUrl: res.imageUrl } : item)),
        );
        setDraft((current) => (current ? { ...current, imageUrl: res.imageUrl } : current));
        setMessage("商品主图已替换。");
      }
      setCaptureTarget(null);
      return;
    }

    if (captureTarget.kind === "swatch-edit" && draft?.id) {
      let nextUrl = URL.createObjectURL(blob);
      if (directoryId !== "demo-directory") {
        const uploaded = await uploadProductSwatch(draft.id, blob);
        nextUrl = uploaded.swatchUrl;
      }
      setDraft((current) =>
        current
          ? {
              ...current,
              colors: current.colors.map((c) =>
                c.id === captureTarget.colorId ? { ...c, swatchUrl: nextUrl } : c,
              ),
            }
          : current,
      );
      setMessage(`已更新“${captureTarget.colorName}”色卡，请点击「保存校对」保存。`);
      setCaptureTarget(null);
      return;
    }

    if (captureTarget.kind === "swatch-new") {
      setNewColorFile(blob);
      setNewColorPreviewUrl((prev) => {
        if (prev && prev.startsWith("blob:")) URL.revokeObjectURL(prev);
        return URL.createObjectURL(blob);
      });
      setCaptureTarget(null);
      return;
    }

    if (captureTarget.kind === "look-image") {
      let nextUrl = URL.createObjectURL(blob);
      if (directoryId !== "demo-directory") {
        const res = await replaceLookImage(captureTarget.lookId, blob);
        nextUrl = res.imageUrl;
      }
      setLooks((current) =>
        current.map((item) =>
          item.id === captureTarget.lookId ? { ...item, imageUrl: nextUrl } : item,
        ),
      );
      setMessage("穿搭主图已替换。");
      setCaptureTarget(null);
      return;
    }

    if (captureTarget.kind === "look-create") {
      setNewLookBlob(blob);
      setNewLookPreviewUrl((prev) => {
        if (prev && prev.startsWith("blob:")) URL.revokeObjectURL(prev);
        return URL.createObjectURL(blob);
      });
      setCaptureTarget(null);
    }
  }

  async function handleCreateLookSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!newLookBlob) return;
    const codes = [
      ...new Set(
        newLookCodesInput
          .split(/[\s,，、]+/)
          .map((c) => c.trim().toUpperCase())
          .filter(Boolean),
      ),
    ];
    setLookActionBusy(true);
    try {
      let created: (typeof looks)[number];
      if (directoryId === "demo-directory") {
        created = {
          id: `demo-look-${Date.now()}`,
          sourceDocumentId: "demo-doc",
          collectionName: newLookCollection.trim(),
          imageUrl: URL.createObjectURL(newLookBlob),
          pageNumber: looks.length + 1,
          productCodes: codes,
        };
      } else {
        created = await createLook(directoryId, {
          image: newLookBlob,
          collectionName: newLookCollection.trim(),
          productCodes: codes,
        });
      }
      setLooks((current) => [...current, created]);
      setSelectedId(created.id);
      setAddingLook(false);
      setNewLookBlob(null);
      setNewLookPreviewUrl((prev) => {
        if (prev && prev.startsWith("blob:")) URL.revokeObjectURL(prev);
        return null;
      });
      setNewLookCollection("");
      setNewLookCodesInput("");
      setMessage("已新增一套穿搭。");
      if (directoryId !== "demo-directory") {
        await onDirectoriesChanged();
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "新增穿搭失败，请重试。");
    } finally {
      setLookActionBusy(false);
    }
  }

  async function handleDeleteLook(lookId: string) {
    if (!window.confirm("确定要彻底删除这套穿搭吗？删除后无法恢复。")) return;
    setLookActionBusy(true);
    try {
      if (directoryId !== "demo-directory") {
        await deleteLook(lookId);
      }
      setLooks((current) => {
        const next = current.filter((item) => item.id !== lookId);
        if (selectedId === lookId) {
          setSelectedId(next[0]?.id ?? "");
        }
        return next;
      });
      setMessage("已删除该穿搭。");
      if (directoryId !== "demo-directory") {
        await onDirectoriesChanged();
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "删除穿搭失败，请重试。");
    } finally {
      setLookActionBusy(false);
    }
  }

  function handleRemoveColor(colorId: string) {
    setDraft((current) =>
      current
        ? { ...current, colors: current.colors.filter((color) => color.id !== colorId) }
        : current,
    );
  }

  function commitRenameColor(colorId: string) {
    const trimmed = editingColorName.trim();
    if (trimmed) {
      setDraft((current) =>
        current
          ? {
              ...current,
              colors: current.colors.map((color) =>
                color.id === colorId ? { ...color, name: trimmed } : color,
              ),
            }
          : current,
      );
    }
    setEditingColorId(null);
    setEditingColorName("");
  }

  async function save() {
    if (!draft) return;
    setProducts((current) =>
      current.map((product) => (product.id === draft.id ? draft : product)),
    );
    if (section === "looks" && selectedLook) {
      setIssues((current) =>
        current.map((issue) =>
          issue.pageNumber === selectedLook.pageNumber &&
          (!issue.productCode || issue.productCode === draft.code)
            ? { ...issue, resolved: true }
            : issue,
        ),
      );
    }
    if (directoryId !== "demo-directory") {
      try {
        const updated = await updateProduct(draft.id, {
          name: draft.name,
          priceCents: draft.priceCents,
          fabric: draft.fabric,
          description: draft.description,
          colors: draft.colors.map((color) => ({
            id: color.id,
            name: color.name,
            swatchUrl: color.swatchUrl,
          })),
        });
        if (Array.isArray(updated?.colors)) {
          setProducts((current) =>
            current.map((product) =>
              product.id === draft.id ? { ...product, colors: updated.colors } : product,
            ),
          );
          setDraft((current) =>
            current ? { ...current, colors: updated.colors } : current,
          );
        }
        setMessage("校对内容已保存。");
      } catch (error) {
        const detail = error instanceof Error ? error.message : "";
        setMessage(detail ? `保存失败：${detail}` : "保存失败，请检查登录状态后重试。");
      }
    } else {
      setMessage("示例校对已保存在当前页面。");
    }
    setEditorOpen(false);
  }

  async function publish() {
    if (unresolvedIssues.length > 0) return;
    if (directoryId === "demo-directory") {
      rememberPublishedDemoReview();
      setIssues([]);
      setEditorOpen(false);
      setMessage("更新已发布，校对提示已清除。");
      return;
    }
    try {
      const result = await publishDirectory(directoryId);
      setIssues([]);
      setEditorOpen(false);
      setMessage(`已发布分享站版本 v${result.version}。`);
    } catch {
      setMessage("发布失败，请先处理未解决的校对项。");
    }
  }

  async function reprocessDocument(document: SourceDocumentSummary) {
    try {
      const result = await reprocessSourceDocument(document.id);
      setMessage(`已重新提交处理任务 ${result.jobId}，请在“导入 PDF”查看进度。`);
      setDocuments(await listSourceDocuments(directoryId));
      await onDirectoriesChanged();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "重新处理失败。");
    }
  }

  async function resolveIssue(id: string) {
    setIssues((current) =>
      current.map((issue) => (issue.id === id ? { ...issue, resolved: true } : issue)),
    );
    if (!id.startsWith("demo-")) await resolveReviewIssue(id).catch(() => undefined);
  }

  const captureModal = (
    <ImageCaptureModal
      open={captureTarget !== null}
      title={
        captureTarget?.kind === "swatch-edit"
          ? `截取“${captureTarget.colorName}”色卡`
          : captureTarget?.kind === "swatch-new"
            ? "截取新颜色色卡"
            : captureTarget?.kind === "look-image"
              ? "替换穿搭主图"
              : captureTarget?.kind === "look-create"
                ? "截取或上传新增穿搭主图"
                : "替换商品主图"
      }
      subtitle={
        captureTarget?.kind === "swatch-edit" || captureTarget?.kind === "swatch-new"
          ? "建议框选纯色/面料色卡小方块，支持截屏选取、Ctrl+V 粘贴或上传图片"
          : "支持截屏选取、Ctrl+V 粘贴截图或上传本地图片，可拖拽拉框精准裁剪"
      }
      maxEdge={
        captureTarget?.kind === "swatch-edit" || captureTarget?.kind === "swatch-new" ? 240 : 1400
      }
      onCancel={() => setCaptureTarget(null)}
      onConfirm={handleCaptureConfirm}
    />
  );

  const addLookModal = addingLook && (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={() => !lookActionBusy && setAddingLook(false)}
    >
      <form
        className="modal-card add-look-modal"
        role="dialog"
        aria-modal="true"
        aria-label="新增穿搭"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => void handleCreateLookSubmit(event)}
      >
        <div className="capture-modal__header">
          <div>
            <h3>新增穿搭</h3>
            <p className="capture-modal__sub">截取或上传穿搭主图，并勾选关联单品货号</p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="关闭新增穿搭"
            disabled={lookActionBusy}
            onClick={() => setAddingLook(false)}
          >
            <X size={18} />
          </button>
        </div>

        <div className="add-look-modal__body">
          <div className="add-look-modal__image-row">
            {newLookPreviewUrl ? (
              <img
                className="add-look-modal__preview"
                src={newLookPreviewUrl}
                alt="新增穿搭主图预览"
              />
            ) : (
              <div className="add-look-modal__placeholder">尚未选择主图</div>
            )}
            <button
              type="button"
              className="secondary-button"
              onClick={() => setCaptureTarget({ kind: "look-create" })}
            >
              <Camera size={15} /> {newLookBlob ? "重新截屏 / 选图" : "截屏 / 粘贴 / 选图"}
            </button>
          </div>

          <label>
            系列 / 备注名（选填）
            <input
              type="text"
              placeholder="例如：冬季主推 Look"
              value={newLookCollection}
              onChange={(event) => setNewLookCollection(event.target.value)}
            />
          </label>

          <label>
            关联货号（逗号或空格分隔）
            <input
              type="text"
              placeholder="例如：Y59AN7037, Y59BM7191"
              value={newLookCodesInput}
              onChange={(event) => setNewLookCodesInput(event.target.value)}
            />
          </label>

          {products.length > 0 && (
            <div className="add-look-modal__chips">
              <span>快速点选已有商品：</span>
              <div>
                {products.slice(0, 24).map((prod) => {
                  const selectedCodes = newLookCodesInput
                    .split(/[\s,，、]+/)
                    .map((s) => s.trim().toUpperCase())
                    .filter(Boolean);
                  const active = selectedCodes.includes(prod.code);
                  return (
                    <button
                      type="button"
                      key={prod.id}
                      className={active ? "is-selected" : ""}
                      onClick={() => {
                        const next = active
                          ? selectedCodes.filter((c) => c !== prod.code)
                          : [...selectedCodes, prod.code];
                        setNewLookCodesInput(next.join(", "));
                      }}
                    >
                      {prod.code}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="capture-modal__footer">
          <button
            type="button"
            className="secondary-button"
            disabled={lookActionBusy}
            onClick={() => setAddingLook(false)}
          >
            取消
          </button>
          <button
            type="submit"
            className="primary-button"
            disabled={!newLookBlob || lookActionBusy}
          >
            <Check size={15} /> {lookActionBusy ? "正在创建..." : "确认新增"}
          </button>
        </div>
      </form>
    </div>
  );

  if (!selectedLook && products.length === 0) {
    return (
      <div className="admin-content">
        <div className="admin-empty-row">
          <p>这个目录还没有可校对的内容。上传 PDF 或手动新增穿搭后会出现在这里。</p>
          <button
            type="button"
            className="primary-button"
            onClick={() => setAddingLook(true)}
          >
            <Plus size={15} /> 新增穿搭
          </button>
        </div>
        {addLookModal}
        {captureModal}
      </div>
    );
  }

  const reviewEditor = draft ? (
    <section
      className="review-editor review-editor--floating"
      role="dialog"
      aria-modal="true"
      aria-label="校对商品"
    >
      <div className="review-editor__heading">
        <div>
          <p className="eyebrow">
            {section === "products" ? draft.code : (selectedLook?.collectionName ?? "")}
          </p>
          <h3>{section === "products" ? "编辑单品信息" : "本套关联单品"}</h3>
        </div>
        <button
          type="button"
          className="icon-button"
          aria-label="关闭校对"
          onClick={() => setEditorOpen(false)}
        >
          <X size={18} />
        </button>
      </div>

      <div className="review-editor__body">
        {section === "looks" && selectedLook && (
          <div className="linked-code-list">
            {selectedLook.productCodes.map((code, index) => (
              <button
                type="button"
                key={code}
                className={draft.code === code ? "is-selected" : ""}
                onClick={() => {
                  const product = products.find((item) => item.code === code);
                  if (product) {
                    setDraft(product);
                    setEditorOpen(true);
                  }
                }}
              >
                <span>{index + 1}</span>
                <strong>{code}</strong>
                {products.some((product) => product.code === code) ? (
                  <Check size={14} />
                ) : (
                  <CircleAlert size={14} />
                )}
              </button>
            ))}
          </div>
        )}

        <div className="review-editor__hero">
          <div className="review-editor__thumb">
            <img src={draft.imageUrl} alt={draft.name || draft.code} />
            <input
              ref={productImageInputRef}
              className="sr-only-file-input"
              type="file"
              accept="image/*"
              aria-label="替换主图"
              onChange={(event) => {
                const nextImage = event.target.files?.[0];
                if (!nextImage || !draft.id) return;
                void replaceProductImage(draft.id, nextImage)
                  .then((res) => {
                    setProducts((current) =>
                      current.map((item) =>
                        item.id === draft.id ? { ...item, imageUrl: res.imageUrl } : item,
                      ),
                    );
                    setDraft((current) =>
                      current ? { ...current, imageUrl: res.imageUrl } : current,
                    );
                    setMessage("商品主图已替换。");
                  })
                  .catch((error) => {
                    const detail = error instanceof Error ? error.message : "";
                    setMessage(detail ? `主图替换失败：${detail}` : "主图替换失败，请重试。");
                  });
              }}
            />
            <button
              type="button"
              className="review-editor__thumb-btn"
              onClick={() => setCaptureTarget({ kind: "product-image" })}
            >
              替换主图
            </button>
          </div>
          <div className="review-editor__hero-meta">
            <div className="review-editor__hero-tags">
              <span className="review-editor__code-pill">{draft.code}</span>
              <span className="review-editor__price-preview">
                {formatCurrency(draft.priceCents)}
              </span>
            </div>
            <label>
              名称
              <input
                value={draft.name ?? ""}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </label>
          </div>
        </div>

        <div className="editor-fields">
          <div className="editor-fields__row--pair">
            <label>
              货号
              <input
                value={draft.code}
                onChange={(event) => setDraft({ ...draft, code: event.target.value })}
              />
            </label>
            <label>
              价格
              <div className="input-prefix">
                <span>¥</span>
                <input
                  type="number"
                  value={draft.priceCents / 100}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      priceCents: Math.round(Number(event.target.value) * 100),
                    })
                  }
                />
              </div>
            </label>
          </div>

          <label className="editor-fields__full">
            面料
            <input
              type="text"
              value={draft.fabric}
              onChange={(event) => setDraft({ ...draft, fabric: event.target.value })}
            />
          </label>

          <div className="review-color-field">
            <div className="review-color-field__head">
              <span className="review-color-field__label">
                颜色 <em>{draft.colors.length} 色</em>
              </span>
              <button
                type="button"
                className="review-color-add-btn"
                onClick={() => setAddingColor((prev) => !prev)}
              >
                <Plus size={13} /> {addingColor ? "收起" : "添加颜色"}
              </button>
            </div>
            {draft.colors.length > 0 ? (
              <div className="review-color-list">
                {draft.colors.map((color) => (
                  <span className="review-color-item" key={color.id}>
                    <img src={color.swatchUrl} alt={`${color.name}色卡`} />
                    {editingColorId === color.id ? (
                      <input
                        className="review-color-item__input"
                        autoFocus
                        aria-label={`编辑颜色名称 ${color.name}`}
                        value={editingColorName}
                        onChange={(event) => setEditingColorName(event.target.value)}
                        onBlur={() => commitRenameColor(color.id)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            commitRenameColor(color.id);
                          } else if (event.key === "Escape") {
                            setEditingColorId(null);
                            setEditingColorName("");
                          }
                        }}
                      />
                    ) : (
                      <span
                        role="button"
                        tabIndex={0}
                        title="点击修改颜色名称"
                        onClick={() => {
                          setEditingColorId(color.id);
                          setEditingColorName(color.name);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            setEditingColorId(color.id);
                            setEditingColorName(color.name);
                          }
                        }}
                      >
                        {color.name}
                      </span>
                    )}
                    <button
                      type="button"
                      className="review-color-item__capture"
                      aria-label={`截取色卡 ${color.name}`}
                      title="截屏 / 粘贴图片替换色卡"
                      onClick={() =>
                        setCaptureTarget({
                          kind: "swatch-edit",
                          colorId: color.id,
                          colorName: color.name,
                        })
                      }
                    >
                      <Camera size={12} />
                    </button>
                    <button
                      type="button"
                      className="review-color-item__remove"
                      aria-label={`删除颜色 ${color.name}`}
                      onClick={() => handleRemoveColor(color.id)}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            ) : (
              <p>尚未识别颜色，可点击右上角手动添加</p>
            )}
            {addingColor && (
              <div className="review-color-adder">
                <input
                  type="color"
                  className="review-color-adder__picker"
                  aria-label="选择颜色色块"
                  value={newColorHex}
                  onChange={(event) => setNewColorHex(event.target.value)}
                />
                <input
                  ref={swatchFileInputRef}
                  className="sr-only-file-input"
                  type="file"
                  accept="image/*"
                  aria-label="上传色卡图"
                  onChange={(event) => {
                    setNewColorFile(event.target.files?.[0] ?? null);
                  }}
                />
                {newColorPreviewUrl && (
                  <img
                    className="review-color-adder__preview"
                    src={newColorPreviewUrl}
                    alt="已截取色卡预览"
                  />
                )}
                <button
                  type="button"
                  className="review-color-adder__upload"
                  onClick={() => setCaptureTarget({ kind: "swatch-new" })}
                >
                  <Camera size={12} /> {newColorFile ? "已截色卡" : "截屏取卡"}
                </button>
                <input
                  type="text"
                  className="review-color-adder__name"
                  placeholder="输入颜色名称，如：牛仔蓝"
                  value={newColorName}
                  onChange={(event) => setNewColorName(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      void handleAddColor();
                    }
                  }}
                />
                <button
                  type="button"
                  className="review-color-adder__confirm"
                  disabled={swatchBusy || !newColorName.trim()}
                  onClick={() => void handleAddColor()}
                >
                  {swatchBusy ? "…" : "添加"}
                </button>
              </div>
            )}
          </div>

          <label className="editor-fields__full">
            简介
            <textarea
              rows={3}
              value={draft.description}
              onChange={(event) => setDraft({ ...draft, description: event.target.value })}
            />
          </label>
        </div>

        {section === "looks" && currentLookIssues.length > 0 && (
          <div className="review-issues">
            {currentLookIssues.slice(0, 5).map((issue) => (
              <button type="button" key={issue.id} onClick={() => openIssue(issue)}>
                <CircleAlert size={15} />
                <span className="review-issue-copy">
                  <small>
                    第 {issue.pageNumber} 页 · {issue.productCode ?? "整页"}
                  </small>
                  <span>{issue.message}</span>
                </span>
              </button>
            ))}
          </div>
        )}
        {message && <p className="inline-message">{message}</p>}
      </div>

      <div className="review-editor__footer">
        <button
          type="button"
          className="secondary-button"
          onClick={() => setEditorOpen(false)}
        >
          取消
        </button>
        <button type="button" className="primary-button" onClick={save}>
          保存校对
        </button>
      </div>
    </section>
  ) : null;

  return (
    <div className="admin-content">
      <section className="review-toolbar review-toolbar--actions-only">
        <div className="review-toolbar__actions">
          <span className="status-pill status-pill--review">
            {unresolvedIssues.length} 个提示
          </span>
          <a
            className="secondary-button"
            href={exportDirectoryUrl(directoryId)}
            target="_blank"
            rel="noreferrer"
          >
            导出备份
          </a>
          <button
            className="primary-button"
            onClick={publish}
            disabled={unresolvedIssues.length > 0}
          >
            <Check size={16} /> 发布更新
          </button>
        </div>
      </section>

      <nav className="review-subnav" aria-label="校对分类">
        <button
          className={section === "looks" ? "is-active" : ""}
          onClick={() => onSectionChange("looks")}
        >
          <BookOpen size={16} />
          穿搭
          <span>{looks.length}</span>
        </button>
        <button
          className={section === "products" ? "is-active" : ""}
          onClick={() => onSectionChange("products")}
        >
          <Database size={16} />
          商品
          <span>{products.length}</span>
        </button>
        <button
          className={section === "documents" ? "is-active" : ""}
          onClick={() => onSectionChange("documents")}
        >
          <FileText size={16} />
          PDF
          <span>{documentCount}</span>
        </button>
        <button
          className={section === "issues" ? "is-active" : ""}
          onClick={() => onSectionChange("issues")}
        >
          <CircleAlert size={16} />
          待校对
          <span>{unresolvedIssues.length}</span>
        </button>
      </nav>

      {message && !editorOpen && <p className="inline-message">{message}</p>}

      {section === "documents" ? (
        <section className="document-review-panel">
          <div className="document-review-panel__heading">
            <p className="eyebrow">PDF 资料</p>
            <h2>本季 PDF</h2>
            <p>已处理的 PDF 会保留源文件与自动裂变记录。</p>
          </div>
          {documents.length === 0 && documentCount === 0 ? (
            <div className="admin-empty-row">
              <p>当前目录还没有 PDF，请先在“导入 PDF”中添加。</p>
            </div>
          ) : (
            <div className="document-review-list">
              {documents.map((document) => (
                <article className="document-review-card" key={document.id}>
                  <FileText size={22} />
                  <div>
                    <strong>{document.fileName}</strong>
                    <span>
                      {(document.byteSize / 1024 / 1024).toFixed(1)} MB
                      {document.pageCount > 0 ? ` · ${document.pageCount} 页` : ""}
                    </span>
                    {document.latestJob?.message && (
                      <span>{document.latestJob.message}</span>
                    )}
                  </div>
                  <div className="document-review-card__actions">
                    <a
                      className="secondary-button"
                      href={sourceDocumentFileUrl(document.id)}
                      target="_blank"
                      rel="noreferrer"
                    >
                      查看 PDF
                    </a>
                    <button
                      className="text-button"
                      onClick={() => void reprocessDocument(document)}
                    >
                      重新处理
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : section === "issues" ? (
        <section className="review-issues-panel">
          <div className="review-issues-panel__heading">
            <p className="eyebrow">校对队列</p>
            <h2>待校对项</h2>
            <p>选择问题进入对应穿搭，保存校对后会自动清除该页提示。</p>
          </div>
          {unresolvedIssues.length === 0 ? (
            <div className="admin-empty-row">
              <p>当前没有待校对项，可以发布更新。</p>
            </div>
          ) : (
            <div className="issue-review-list">
              {unresolvedIssues.map((issue) => (
                <article className="issue-review-card" key={issue.id}>
                  <CircleAlert size={18} />
                  <div>
                    <em>{issue.severity === "blocker" ? "阻断" : "警告"}</em>{" "}
                    <span>
                      第 {issue.pageNumber} 页 · {issue.productCode ?? "整页"}
                    </span>
                    <strong>{issue.message}</strong>
                  </div>
                  <div className="issue-review-card__actions">
                    <button className="secondary-button" onClick={() => openIssue(issue)}>
                      去校对
                    </button>
                    <button
                      className="text-button text-button--muted"
                      onClick={() => resolveIssue(issue.id)}
                    >
                      标记已处理
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : section === "products" ? (
        <div className="product-review-layout">
          <section className="product-review-browser">
            <div className="product-review-browser__heading">
              <div>
                <p className="eyebrow">商品资料</p>
                <h2>全部商品</h2>
              </div>
              <span>
                {normalizedProductQuery
                  ? `${filteredProducts.length} / ${products.length} 件`
                  : `${products.length} 件`}
              </span>
            </div>
            <label className="product-review-search">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={productQuery}
                onChange={(event) => setProductQuery(event.target.value)}
                placeholder="输入货号搜索"
                aria-label="按货号搜索商品"
              />
            </label>
            <div className="product-review-list">
              {filteredProducts.map((product) => (
                <button
                  key={product.id}
                  className={
                    draft?.id === product.id
                      ? "product-review-card is-selected"
                      : "product-review-card"
                  }
                  onClick={() => {
                    setDraft(product);
                    setEditorOpen(true);
                  }}
                >
                  <img src={product.imageUrl} alt="" loading="lazy" />
                  <span>
                    <strong>{product.code}</strong>
                    <em>{product.name ?? "未命名单品"}</em>
                    <small>
                      {formatCurrency(product.priceCents)} · {product.colors.length} 个颜色
                    </small>
                  </span>
                </button>
              ))}
              {filteredProducts.length === 0 && (
                <div className="product-review-empty">没有匹配这个货号的商品。</div>
              )}
            </div>
          </section>
        </div>
      ) : (
        <div className="review-layout">
          <aside
            className="look-thumbnails"
            aria-label="识别出的穿搭"
            onWheel={(event) => {
              const rail = event.currentTarget;
              const canScrollHorizontally = rail.scrollWidth > rail.clientWidth;
              if (
                canScrollHorizontally &&
                Math.abs(event.deltaY) > Math.abs(event.deltaX)
              ) {
                rail.scrollLeft += event.deltaY;
              }
            }}
          >
            <button
              type="button"
              className="look-thumbnails__add"
              aria-label="新增穿搭"
              onClick={() => setAddingLook(true)}
            >
              <Plus size={18} />
              <span>新增</span>
            </button>
            {looks.map((look, index) => (
              <button
                key={look.id}
                className={selectedId === look.id ? "is-selected" : ""}
                onClick={() => chooseLook(look.id)}
              >
                <img src={look.imageUrl} alt="" />
                <span>{String(index + 1).padStart(2, "0")}</span>
              </button>
            ))}
          </aside>

          {selectedLook ? (
            <>
              <motion.section
                className="review-image review-image--swipe"
                tabIndex={0}
                role="group"
                aria-label="校对穿搭大图，可左右滑动切换"
                data-testid="admin-review-swipe"
                data-look-id={selectedLook.id}
                drag="x"
                dragConstraints={{ left: 0, right: 0 }}
                dragElastic={0.08}
                onDragEnd={(_, info) => {
                  if (info.offset.x < -55 || info.velocity.x < -350) changeLook(1);
                  if (info.offset.x > 55 || info.velocity.x > 350) changeLook(-1);
                }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowLeft") {
                    event.preventDefault();
                    changeLook(-1);
                  }
                  if (event.key === "ArrowRight") {
                    event.preventDefault();
                    changeLook(1);
                  }
                }}
                initial={reduceMotion ? false : { opacity: 0.72 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.22 }}
              >
                <motion.img
                  key={selectedLook.id}
                  src={selectedLook.imageUrl}
                  alt={`${selectedLook.collectionName} 第 ${selectedLook.pageNumber} 页穿搭`}
                  draggable={false}
                  initial={reduceMotion ? false : { opacity: 0, scale: 1.006 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ duration: 0.2 }}
                />
                <div className="review-image__badge">
                  <Sparkles size={14} />
                  OCR 置信度 96%
                </div>
                <span className="review-image__counter">
                  {selectedLookIndex + 1} / {looks.length}
                </span>
                <button
                  className="review-image__nav review-image__nav--prev"
                  aria-label="上一套穿搭"
                  onClick={() => changeLook(-1)}
                >
                  <ArrowLeft size={17} />
                </button>
                <button
                  className="review-image__nav review-image__nav--next"
                  aria-label="下一套穿搭"
                  onClick={() => changeLook(1)}
                >
                  <ArrowRight size={17} />
                </button>
              </motion.section>

              <section className="look-product-strip">
                <div className="look-product-strip__heading">
                  <p className="eyebrow">本套关联商品</p>
                  <div className="look-product-strip__actions">
                    <span>{linked.length} 件</span>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setCaptureTarget({ kind: "look-image", lookId: selectedLook.id })}
                    >
                      <Camera size={14} /> 替换主图
                    </button>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        const input = window.prompt(
                          "输入本套关联的货号列表（用逗号或空格分隔）",
                          selectedLook.productCodes.join(", "),
                        );
                        if (input === null) return;
                        const codes = input
                          .split(/[\s,，、]+/)
                          .map((c) => c.trim().toUpperCase())
                          .filter(Boolean);
                        void updateLook(selectedLook.id, { productCodes: codes })
                          .then(() => {
                            setLooks((current) =>
                              current.map((item) =>
                                item.id === selectedLook.id ? { ...item, productCodes: codes } : item,
                              ),
                            );
                            setMessage("已更新本套穿搭关联单品。");
                          })
                          .catch((error) => {
                            const detail = error instanceof Error ? error.message : "";
                            setMessage(detail ? `关联更新失败：${detail}` : "关联更新失败，请重试。");
                          });
                      }}
                    >
                      调整关联
                    </button>
                    <button
                      type="button"
                      className="text-button text-button--danger"
                      disabled={lookActionBusy}
                      onClick={() => void handleDeleteLook(selectedLook.id)}
                    >
                      <Trash2 size={14} /> 删除穿搭
                    </button>
                  </div>
                </div>
                <div className="look-product-strip__items">
                  {linked.map((product) => (
                    <button key={product.id} onClick={() => {
                      setDraft(product);
                      setEditorOpen(true);
                    }}>
                      <img src={product.imageUrl} alt="" loading="lazy" />
                      <span>
                        <strong>{product.code}</strong>
                        <em>{product.name ?? "未命名单品"}</em>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            </>
          ) : (
            <div className="admin-empty-row">
              <p>当前目录还没有穿搭，点击左侧「+ 新增」即可手动添加。</p>
            </div>
          )}
        </div>
      )}

      {editorOpen && reviewEditor && (
        <>
          <button
            className="review-editor-backdrop"
            aria-label="关闭商品校对"
            onClick={() => setEditorOpen(false)}
          />
          {reviewEditor}
        </>
      )}
      {addLookModal}
      {captureModal}
    </div>
  );
}

const defaultProvider: AiProviderInput = {
  label: "DeepSeek 官方",
  kind: "deepseek",
  baseUrl: "https://api.deepseek.com",
  model: "deepseek-flash",
  fallbackModel: "deepseek-v4-pro",
  ocrMode: "deepseek",
  maxPages: 160,
  timeoutSeconds: 120,
  apiKey: "",
};

function AdminSettings() {
  return (
    <div className="admin-content admin-content--narrow admin-settings-stack">
      <AdminModels embedded />
      <AdminAccount embedded />
    </div>
  );
}

function AdminModels({ embedded = false }: { embedded?: boolean }) {
  const [provider, setProvider] = useState<AiProviderInput>(() => {
    return (DEMO_MODE ? readDemoAiProvider() : null) ?? defaultProvider;
  });
  const [keyHint, setKeyHint] = useState(() => {
    const initial = DEMO_MODE ? readDemoAiProvider() : null;
    return initial?.apiKey ? `••••${initial.apiKey.slice(-4)}` : "未配置";
  });
  const [message, setMessage] = useState("");
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    void listAiProviders()
      .then((items) => {
        const saved = items.find((item) => item.enabled) ?? items[0];
        if (!saved) return;
        setProvider({
          id: saved.id,
          label: saved.label,
          kind: saved.kind,
          baseUrl: saved.baseUrl,
          model: saved.model,
          fallbackModel: saved.fallbackModel,
          ocrMode: saved.ocrMode,
          maxPages: saved.maxPages,
          timeoutSeconds: saved.timeoutSeconds,
        });
        setKeyHint(saved.keyHint ?? "未配置");
      })
      .catch(() => undefined);
  }, []);

  async function testConnection() {
    if (!provider.id) {
      setMessage("请先保存配置，再测试连接。");
      return;
    }
    setTesting(true);
    setMessage("");
    try {
      const result = await testAiProvider(provider.id);
      setMessage(`${result.message} · ${result.latencyMs}ms`);
    } catch (error) {
      setMessage(
        DEMO_MODE
          ? "配置已保存；本地预览需通过 Wrangler Dev 才能连接模型。纯图 PDF 默认自动使用 Cloudflare Workers AI 免费视觉兜底。"
          : error instanceof Error
            ? error.message
            : "连接测试失败，请检查配置。",
      );
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    try {
      const saved = await saveAiProvider(provider);
      setProvider((current) => ({ ...current, id: saved.id, apiKey: "" }));
      setKeyHint(saved.keyHint ?? keyHint);
      setMessage("配置已保存，可以测试连接。");
    } catch {
      if (!DEMO_MODE) {
        setMessage("保存失败，请检查登录状态和接口配置。");
        return;
      }
      const localProvider = {
        ...provider,
        id: provider.id ?? "demo-local",
      };
      rememberDemoAiProvider(localProvider);
      setProvider(localProvider);
      setKeyHint(
        localProvider.apiKey
          ? `••••${localProvider.apiKey.slice(-4)}`
          : keyHint,
      );
      setMessage("配置已保存，可以测试连接。");
    }
  }

  return (
    <div className={embedded ? undefined : "admin-content admin-content--narrow"}>
      <section className="settings-intro">
        <div>
          <p className="eyebrow">自动识别</p>
          <h2>模型与密钥</h2>
          <p>Key 只在服务端使用，AES-256-GCM 加密保存。后台永远不会回显明文。</p>
        </div>
        <KeyRound size={32} />
      </section>

      <form
        className="settings-form"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <div className="form-section">
          <h3>接口</h3>
          <label>
            配置名称
            <input
              value={provider.label}
              onChange={(event) => setProvider({ ...provider, label: event.target.value })}
            />
          </label>
          <label>
            接口类型
            <select
              value={provider.kind}
              onChange={(event) =>
                setProvider({
                  ...provider,
                  kind: event.target.value as AiProviderInput["kind"],
                })
              }
            >
              <option value="deepseek">DeepSeek 官方</option>
              <option value="openai-compatible">OpenAI 兼容接口</option>
            </select>
          </label>
          <label>
            Base URL
            <input
              type="url"
              value={provider.baseUrl}
              onChange={(event) => setProvider({ ...provider, baseUrl: event.target.value })}
            />
          </label>
          <label>
            API Key
            <div className="secret-input">
              <input
                type="password"
                placeholder={`已保存 ${keyHint}，留空则不修改`}
                value={provider.apiKey ?? ""}
                onChange={(event) => setProvider({ ...provider, apiKey: event.target.value })}
              />
              <span>{keyHint}</span>
            </div>
          </label>
        </div>

        <div className="form-section">
          <h3>识别</h3>
          <label>
            主模型
            <input
              value={provider.model}
              onChange={(event) => setProvider({ ...provider, model: event.target.value })}
            />
          </label>
          <label>
            兜底模型
            <input
              value={provider.fallbackModel ?? ""}
              onChange={(event) => setProvider({ ...provider, fallbackModel: event.target.value })}
            />
          </label>
          <label>
            OCR 模式
            <select
              value={provider.ocrMode}
              onChange={(event) =>
                setProvider({
                  ...provider,
                  ocrMode: event.target.value as AiProviderInput["ocrMode"],
                })
              }
            >
              <option value="deepseek">DeepSeek OCR 优先</option>
              <option value="vision">视觉模型 OCR</option>
              <option value="disabled">关闭 OCR</option>
            </select>
          </label>
          <div className="inline-fields">
            <label>
              单任务页数
              <input
                type="number"
                value={provider.maxPages}
                onChange={(event) =>
                  setProvider({ ...provider, maxPages: Number(event.target.value) })
                }
              />
            </label>
            <label>
              超时（秒）
              <input
                type="number"
                value={provider.timeoutSeconds}
                onChange={(event) =>
                  setProvider({ ...provider, timeoutSeconds: Number(event.target.value) })
                }
              />
            </label>
          </div>
        </div>

        {message && <p className="inline-message">{message}</p>}

        <div className="settings-actions">
          <button
            className="secondary-button"
            type="button"
            onClick={testConnection}
            disabled={testing || !provider.id || keyHint === "未配置"}
          >
            {testing ? <LoaderCircle size={16} className="spin" /> : <RefreshCw size={16} />}
            {testing ? "正在测试" : "测试连接"}
          </button>
          <button className="primary-button" type="submit">
            <Check size={16} /> 保存配置
          </button>
        </div>
      </form>
    </div>
  );
}

function AdminAccount({ embedded = false }: { embedded?: boolean }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [sessions, setSessions] = useState<AdminSessionItem[]>([]);
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [revokeOthers, setRevokeOthers] = useState(false);
  const [message, setMessage] = useState("");

  async function refreshAccount() {
    try {
      const [me, list] = await Promise.all([getAdminSession(), listAdminSessions()]);
      setUser(me.user);
      setSessions(list);
    } catch {
      setUser(null);
      setSessions([]);
    }
  }

  useEffect(() => {
    void refreshAccount();
  }, []);

  async function handleChangePassword(event: React.FormEvent) {
    event.preventDefault();
    setMessage("");
    try {
      await changeAdminPassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: revokeOthers,
      });
      setCurrentPassword("");
      setNewPassword("");
      setMessage("管理员密码已更新。");
      await refreshAccount();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "修改密码失败");
    }
  }

  async function handleLogout() {
    await adminLogout().catch(() => undefined);
    window.location.href = "/admin/login";
  }

  return (
    <div className={embedded ? "admin-settings-stack" : "admin-content admin-content--narrow admin-settings-stack"}>
      <section className="settings-intro">
        <div>
          <p className="eyebrow">账号与安全</p>
          <h2>{user ? user.email : "本地演示管理员"}</h2>
          <p>支持电脑与手机同时登录，登录状态保持 30 天，可随时修改密码或管理设备。</p>
        </div>
        <button className="secondary-button" type="button" onClick={() => void handleLogout()}>
          退出当前设备
        </button>
      </section>

      <form className="settings-form" onSubmit={handleChangePassword}>
        <div className="form-section">
          <h3>修改密码</h3>
          <label>
            当前密码
            <input
              type="password"
              autoComplete="current-password"
              placeholder="输入当前密码"
              required
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
            />
          </label>
          <label>
            新密码（至少 8 位）
            <input
              type="password"
              autoComplete="new-password"
              placeholder="至少 8 位新密码"
              required
              minLength={8}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
            />
          </label>
          <label className="account-checkbox">
            <input
              type="checkbox"
              checked={revokeOthers}
              onChange={(event) => setRevokeOthers(event.target.checked)}
            />
            <span>同时下线其他已登录设备</span>
          </label>
        </div>

        {message && <p className="inline-message">{message}</p>}

        <div className="settings-actions">
          <button className="primary-button" type="submit">
            <Check size={16} /> 更新管理员密码
          </button>
        </div>
      </form>

      <section className="admin-panel">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">在线设备</p>
            <h3>已登录会话（{sessions.length}）</h3>
          </div>
          <button
            type="button"
            className="text-button panel-toggle"
            aria-expanded={sessionsOpen}
            onClick={() => setSessionsOpen((current) => !current)}
          >
            {sessionsOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
            {sessionsOpen ? "收起会话" : "展开会话"}
          </button>
        </div>
        {sessionsOpen &&
          (sessions.length === 0 ? (
            <p className="session-empty">当前未连接 Worker 会话接口，或仅处于本地演示模式。</p>
          ) : (
            <div className="session-list">
              {sessions.map((session) => (
                <div className="session-row" key={session.id}>
                  <div>
                    <strong>{session.current ? "当前设备" : "其他设备"}</strong>
                    <div className="session-row__meta">
                      {session.userAgent || "未知浏览器"} · 最近活跃 {session.lastSeenAt}
                    </div>
                  </div>
                  {!session.current && (
                    <button
                      type="button"
                      className="text-button text-button--muted"
                      onClick={() =>
                        void revokeAdminSession(session.id).then(() => refreshAccount())
                      }
                    >
                      下线
                    </button>
                  )}
                </div>
              ))}
            </div>
          ))}
      </section>
    </div>
  );
}

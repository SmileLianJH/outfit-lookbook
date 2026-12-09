import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, Clipboard, Crop, Upload, X } from "lucide-react";

type Rect = { x: number; y: number; width: number; height: number };

export type ImageCaptureModalProps = {
  open: boolean;
  title: string;
  subtitle?: string;
  maxEdge?: number;
  onCancel: () => void;
  onConfirm: (blob: Blob) => Promise<void> | void;
};

export function ImageCaptureModal({
  open,
  title,
  subtitle = "支持截屏框选、Ctrl+V 粘贴截图或上传本地图片",
  maxEdge = 1400,
  onCancel,
  onConfirm,
}: ImageCaptureModalProps) {
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [selection, setSelection] = useState<Rect | null>(null);
  const [dragging, setDragging] = useState(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const imgRef = useRef<HTMLImageElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const resetImage = useCallback((nextUrl: string | null) => {
    setImageSrc((prev) => {
      if (prev && prev.startsWith("blob:")) URL.revokeObjectURL(prev);
      return nextUrl;
    });
    setSelection(null);
    setError("");
  }, []);

  useEffect(() => {
    if (!open) {
      resetImage(null);
      setBusy(false);
      setDragging(false);
      setDragStart(null);
    }
  }, [open, resetImage]);

  const loadBlob = useCallback(
    (blob: Blob) => {
      const url = URL.createObjectURL(blob);
      resetImage(url);
    },
    [resetImage],
  );

  useEffect(() => {
    if (!open) return;
    const handlePaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const blob = item.getAsFile();
          if (blob) {
            event.preventDefault();
            loadBlob(blob);
            return;
          }
        }
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("paste", handlePaste);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("paste", handlePaste);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, busy, loadBlob, onCancel]);

  async function handleScreenCapture() {
    setError("");
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError("当前浏览器不支持直接截屏，请用系统/微信截图后直接按 Ctrl+V 粘贴");
      return;
    }
    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { cursor: "never" } as MediaTrackConstraints,
        audio: false,
      });
      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      // Wait a frame so video dimensions are ready
      await new Promise<void>((resolve) => {
        if (video.videoWidth > 0) {
          requestAnimationFrame(() => resolve());
        } else {
          video.onloadedmetadata = () => requestAnimationFrame(() => resolve());
        }
      });
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("画布初始化失败");
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) throw new Error("截屏生成失败");
      loadBlob(blob);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      if (msg && !/cancel|abort|denied|notallowed/i.test(msg)) {
        setError(msg);
      } else if (/denied|notallowed/i.test(msg)) {
        setError("已取消截屏授权，也可以用系统截图后按 Ctrl+V 粘贴");
      }
    } finally {
      stream?.getTracks().forEach((track) => track.stop());
    }
  }

  function getRelativePoint(clientX: number, clientY: number) {
    const img = imgRef.current;
    if (!img) return null;
    const rect = img.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
    const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
    return { x, y };
  }

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (!imageSrc) return;
    const pt = getRelativePoint(event.clientX, event.clientY);
    if (!pt) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    setDragStart(pt);
    setSelection({ x: pt.x, y: pt.y, width: 0, height: 0 });
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragging || !dragStart) return;
    const pt = getRelativePoint(event.clientX, event.clientY);
    if (!pt) return;
    setSelection({
      x: Math.min(dragStart.x, pt.x),
      y: Math.min(dragStart.y, pt.y),
      width: Math.abs(pt.x - dragStart.x),
      height: Math.abs(pt.y - dragStart.y),
    });
  }

  function handlePointerUp(event: React.PointerEvent<HTMLDivElement>) {
    if (!dragging) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
    setDragStart(null);
    setSelection((current) =>
      current && current.width >= 6 && current.height >= 6 ? current : null,
    );
  }

  async function handleConfirm() {
    const img = imgRef.current;
    if (!img || !imageSrc) return;
    setBusy(true);
    setError("");
    try {
      const displayW = img.clientWidth || img.naturalWidth;
      const displayH = img.clientHeight || img.naturalHeight;
      const scaleX = img.naturalWidth / Math.max(1, displayW);
      const scaleY = img.naturalHeight / Math.max(1, displayH);

      const sx = selection ? Math.round(selection.x * scaleX) : 0;
      const sy = selection ? Math.round(selection.y * scaleY) : 0;
      const sw = selection ? Math.max(1, Math.round(selection.width * scaleX)) : img.naturalWidth;
      const sh = selection ? Math.max(1, Math.round(selection.height * scaleY)) : img.naturalHeight;

      const scaleDown = Math.min(1, maxEdge / Math.max(sw, sh));
      const outW = Math.max(1, Math.round(sw * scaleDown));
      const outH = Math.max(1, Math.round(sh * scaleDown));

      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("画布导出失败");
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

      const blob =
        (await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/webp", 0.9),
        )) ??
        (await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png")));
      if (!blob) throw new Error("图片编码失败");
      await onConfirm(blob);
    } catch (err) {
      setError(err instanceof Error ? err.message : "上传失败，请重试");
      setBusy(false);
    }
  }

  if (!open) return null;

  return (
    <div className="modal-backdrop capture-modal-backdrop" role="presentation" onClick={() => !busy && onCancel()}>
      <div
        className="modal-card capture-modal"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="capture-modal__header">
          <div>
            <h3>{title}</h3>
            <p className="capture-modal__sub">{subtitle}</p>
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="关闭截图窗口"
            disabled={busy}
            onClick={onCancel}
          >
            <X size={18} />
          </button>
        </div>

        <div className="capture-modal__toolbar">
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={() => void handleScreenCapture()}
          >
            <Camera size={15} /> 截屏选取
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={15} /> 选择本地图片
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="sr-only-file-input"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) loadBlob(file);
              event.target.value = "";
            }}
          />
          {imageSrc && selection && (
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => setSelection(null)}
            >
              清除框选（使用整图）
            </button>
          )}
        </div>

        <div className="capture-modal__body">
          {imageSrc ? (
            <div className="capture-stage-wrap">
              <div className="capture-stage-tip">
                <Crop size={14} />
                <span>
                  {selection
                    ? "已框选目标区域，可重新拖拽调整，或点击右下角确认上传"
                    : "在图片上按住鼠标拖拽框选区域；不框选则直接使用整张图"}
                </span>
              </div>
              <div
                ref={stageRef}
                className="capture-stage"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
              >
                <img ref={imgRef} src={imageSrc} alt="待裁剪画面" draggable={false} />
                {selection && selection.width > 2 && selection.height > 2 && (
                  <div
                    className="capture-selection-box"
                    style={{
                      left: `${selection.x}px`,
                      top: `${selection.y}px`,
                      width: `${selection.width}px`,
                      height: `${selection.height}px`,
                    }}
                  />
                )}
              </div>
            </div>
          ) : (
            <div className="capture-empty">
              <Clipboard size={28} />
              <strong>直接按 Ctrl + V 粘贴截图</strong>
              <p>也可点击上方「截屏选取」捕获当前屏幕/PDF 画面后拉框裁剪，或上传本地图片</p>
            </div>
          )}
          {error && <div className="error-banner">{error}</div>}
        </div>

        <div className="capture-modal__footer">
          <button type="button" className="secondary-button" disabled={busy} onClick={onCancel}>
            取消
          </button>
          <button
            type="button"
            className="primary-button"
            disabled={!imageSrc || busy}
            onClick={() => void handleConfirm()}
          >
            <Check size={15} /> {busy ? "正在上传..." : selection ? "裁剪并上传" : "确认上传"}
          </button>
        </div>
      </div>
    </div>
  );
}

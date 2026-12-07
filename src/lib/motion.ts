import { useEffect } from "react";

export const EDITORIAL_EASE = [0.22, 1, 0.36, 1] as const;
export const SWIPE_EASE = [0.32, 0.72, 0, 1] as const;

export const MODAL_SPRING = {
  type: "spring" as const,
  stiffness: 360,
  damping: 30,
  mass: 0.9,
};

export const SHEET_SPRING = {
  type: "spring" as const,
  stiffness: 380,
  damping: 32,
};

export const backdropVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.22 } },
  exit: { opacity: 0, transition: { duration: 0.18 } },
};

export const drawerVariants = {
  hidden: { opacity: 0, y: 56, scale: 0.96 },
  visible: { opacity: 1, y: 0, scale: 1, transition: MODAL_SPRING },
  exit: {
    opacity: 0,
    y: 40,
    scale: 0.97,
    transition: { duration: 0.2, ease: EDITORIAL_EASE },
  },
};

export const dialogVariants = {
  hidden: { opacity: 0, y: 24, scale: 0.94 },
  visible: { opacity: 1, y: 0, scale: 1, transition: SHEET_SPRING },
  exit: {
    opacity: 0,
    y: 16,
    scale: 0.96,
    transition: { duration: 0.18, ease: EDITORIAL_EASE },
  },
};

export const pageEnterVariants = {
  hidden: { opacity: 0, y: 12 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.26, ease: EDITORIAL_EASE },
  },
};

export const lookbookEnterVariants = {
  hidden: { opacity: 0, scale: 0.985 },
  visible: {
    opacity: 1,
    scale: 1,
    transition: { duration: 0.24, ease: EDITORIAL_EASE },
  },
};

export const lookFlipVariants = {
  enter: (direction: number) => ({
    x: direction >= 0 ? "104%" : "-104%",
    scale: 0.985,
    opacity: 1,
  }),
  center: {
    x: "0%",
    scale: 1,
    opacity: 1,
    transition: { duration: 0.26, ease: SWIPE_EASE },
  },
  exit: (direction: number) => ({
    x: direction >= 0 ? "-104%" : "104%",
    scale: 0.985,
    opacity: 1,
    transition: { duration: 0.22, ease: SWIPE_EASE },
  }),
};

/** 监听 Esc 键关闭当前打开的弹层 */
export function useEscapeKey(active: boolean, onClose: () => void) {
  useEffect(() => {
    if (!active) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [active, onClose]);
}

let scrollLockCount = 0;
let previousBodyOverflow = "";

/** 弹层打开时锁定背景页面滚动，使用引用计数避免嵌套或连续弹窗冲突 */
export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active || typeof document === "undefined") return;
    if (scrollLockCount === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    scrollLockCount += 1;
    return () => {
      scrollLockCount = Math.max(0, scrollLockCount - 1);
      if (scrollLockCount === 0) {
        document.body.style.overflow = previousBodyOverflow;
      }
    };
  }, [active]);
}

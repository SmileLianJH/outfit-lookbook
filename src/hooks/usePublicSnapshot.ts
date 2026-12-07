import { useEffect, useState } from "react";
import { demoSnapshot } from "../data/demo";
import type { PublishedSnapshot } from "../domain/types";

type SnapshotState = {
  snapshot: PublishedSnapshot | null;
  loading: boolean;
  error: string | null;
  source: "api" | "demo" | null;
};

export function usePublicSnapshot(slug: string): SnapshotState {
  const demoMode =
    import.meta.env.DEV &&
    slug === demoSnapshot.slug &&
    import.meta.env.VITE_DEMO_MODE !== "false";
  const [state, setState] = useState<SnapshotState>({
    snapshot: null,
    loading: true,
    error: null,
    source: null,
  });

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      setState((current) => ({ ...current, loading: true, error: null }));
      if (demoMode) {
        try {
          const demoResponse = await fetch("/demo/generated/catalog.json", {
            signal: controller.signal,
          });
          if (!demoResponse.ok) throw new Error("示例目录读取失败");
          const fullDemo = (await demoResponse.json()) as PublishedSnapshot;
          setState({ snapshot: fullDemo, loading: false, error: null, source: "demo" });
        } catch {
          if (controller.signal.aborted) return;
          setState({ snapshot: demoSnapshot, loading: false, error: null, source: "demo" });
        }
        return;
      }

      try {
        const response = await fetch(`/api/public/sites/${encodeURIComponent(slug)}/snapshot`, {
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        if (!response.ok) throw new Error(`快照请求失败：${response.status}`);
        const snapshot = (await response.json()) as PublishedSnapshot;
        setState({ snapshot, loading: false, error: null, source: "api" });
      } catch (error) {
        if (controller.signal.aborted) return;
        setState({
          snapshot: null,
          loading: false,
          error: error instanceof Error ? error.message : "无法加载穿搭手册",
          source: null,
        });
      }
    }

    void load();
    return () => controller.abort();
  }, [slug]);

  return state;
}

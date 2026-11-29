import { useState } from "react";

export function useClipboard() {
  const [copied, setCopied] = useState(false);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      return true;
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const succeeded = document.execCommand("copy");
      area.remove();
      setCopied(succeeded);
      return succeeded;
    }
  }

  return { copied, copy };
}

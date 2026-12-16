import { useEffect } from "react";
import type { ReconMode } from "../../core/visual/bundle.ts";

export interface ReconRenderStatus {
  empty: boolean;
  errors: string[];
}

interface ReconstructionPreviewProps {
  /** The full document, already sanitised and policy-tagged by buildReconBundle. */
  document: string;
  mode: ReconMode;
  title: string;
  onRenderStatus?: (status: ReconRenderStatus) => void;
}

/**
 * A sandboxed preview. "execute" is the only mode that grants allow-scripts,
 * and it never grants allow-same-origin, so the frame keeps a throwaway origin.
 */
export function ReconstructionPreview({ document, mode, title, onRenderStatus }: ReconstructionPreviewProps) {
  const sandbox = mode === "execute" ? "allow-scripts" : "";

  useEffect(() => {
    if (mode !== "execute" || !onRenderStatus) return;
    const handler = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; empty?: unknown; errors?: unknown } | null;
      if (data && data.type === "mapper:recon-status") {
        onRenderStatus({
          empty: data.empty === true,
          errors: Array.isArray(data.errors) ? data.errors.map(String) : [],
        });
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [mode, onRenderStatus]);

  return (
    <iframe
      key={mode}
      className="reconstruction-preview"
      title={title}
      sandbox={sandbox}
      referrerPolicy="no-referrer"
      srcDoc={document}
    />
  );
}

import type { ReconMode } from "../../core/visual/bundle.ts";

interface ReconstructionPreviewProps {
  /** The full document, already sanitised and policy-tagged by buildReconBundle. */
  document: string;
  mode: ReconMode;
  title: string;
}

/**
 * A sandboxed preview. "execute" is the only mode that grants allow-scripts,
 * and it never grants allow-same-origin, so the frame keeps a throwaway origin.
 */
export function ReconstructionPreview({ document, mode, title }: ReconstructionPreviewProps) {
  const sandbox = mode === "execute" ? "allow-scripts" : "";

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

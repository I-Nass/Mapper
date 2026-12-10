import { useState } from "react";

interface CopyButtonProps {
  value: string;
  label?: string;
  className?: string;
  /** A short word shown after a successful copy. */
  copiedLabel?: string;
}

/** Copy a value to the clipboard with a brief confirmation (Section 5.1, Phase 4). */
export function CopyButton({
  value,
  label = "Copy link",
  className = "button button-secondary button-compact",
  copiedLabel = "Copied",
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  async function copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      className={className}
      onClick={() => void copy()}
      aria-label={`${label}: ${value}`}
    >
      {copied ? copiedLabel : label}
    </button>
  );
}

interface ReconstructionPreviewProps {
  html: string;
  title: string;
}

/** A sandboxed preview. The HTML is already sanitised by reconstructRoute. */
export function ReconstructionPreview({ html, title }: ReconstructionPreviewProps) {
  const document = `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    body { margin: 0; font-family: "Segoe UI", system-ui, sans-serif; color: #252b33; background: #f6f8fb; }
    .mapper-preview { max-width: 960px; margin: 0 auto; padding: 24px; background: #fff; }
    .mapper-preview-tablet { max-width: 720px; }
    .mapper-preview-mobile { max-width: 380px; }
    .mapper-preview header h1 { margin: 0 0 12px; font-size: 1.4rem; }
    .mapper-assets { list-style: none; padding: 0; display: flex; gap: 8px; flex-wrap: wrap; }
    .mapper-assets li { border: 1px solid #d7dde3; border-radius: 6px; padding: 4px 6px; font-size: 0.75rem; }
    .mapper-missing { border: 1px dashed #b9853d; background: #fff8ec; color: #6b4a1d; padding: 8px 10px; border-radius: 6px; }
  </style></head><body>${html}</body></html>`;

  return (
    <iframe
      className="reconstruction-preview"
      title={title}
      sandbox=""
      srcDoc={document}
    />
  );
}

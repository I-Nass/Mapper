/** Small helper for a file that the operator saves from the report view. */

export function downloadFile(name: string, parts: BlobPart[], type: string): void {
  const blob = new Blob(parts, { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Give the browser one task to start the download before the URL is free.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

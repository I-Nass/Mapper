import { sliderToZoom, zoomToSlider } from "../../core/structure/viewport.ts";

interface GraphViewportControlsProps {
  zoom: number;
  onZoom: (zoom: number) => void;
  onFit: () => void;
  /** Short description of what is drawn, for example "12 nodes, 3 matching". */
  summary: string;
}

/** Zoom out, a log slider, zoom in and Fit. Shared by the 2D and the 3D view. */
export function GraphViewportControls({ zoom, onZoom, onFit, summary }: GraphViewportControlsProps) {
  return (
    <div className="graph-controls" role="group" aria-label="Graph zoom controls">
      <button
        type="button"
        className="button button-secondary button-compact"
        onClick={() => onZoom(zoom / 1.5)}
        aria-label="Zoom out"
      >
        −
      </button>
      <input
        type="range"
        className="graph-zoom-slider"
        min={0}
        max={100}
        step={1}
        value={zoomToSlider(zoom)}
        onChange={(event) => onZoom(sliderToZoom(Number(event.target.value)))}
        aria-label="Zoom level"
      />
      <button
        type="button"
        className="button button-secondary button-compact"
        onClick={() => onZoom(zoom * 1.5)}
        aria-label="Zoom in"
      >
        +
      </button>
      <button type="button" className="button button-secondary button-compact" onClick={onFit}>
        Fit view
      </button>
      <span className="graph-zoom-readout" aria-live="polite">
        {Math.max(1, Math.round(zoom * 100))}%
      </span>
      <span className="graph-summary">{summary}</span>
    </div>
  );
}

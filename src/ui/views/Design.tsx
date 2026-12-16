import { useMemo, useState } from "react";

import { associateCss, buildModel } from "../../core/visual/index.ts";
import {
  contrastRatio,
  exportTokensCss,
  exportTokensJson,
  exportTokensTailwind,
} from "../../core/visual/exportTokens.ts";
import type { CrawlResult } from "../../core/discovery/crawler.ts";
import { downloadFile } from "../download.ts";
import type { ScanResult } from "../scanBrowser.ts";
import type { SessionView } from "../session.ts";

interface DesignProps {
  session: SessionView | null;
  result: ScanResult | null;
  crawl?: CrawlResult | null;
}

function inlineStyles(html: string): string[] {
  const parts: string[] = [];
  for (const match of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) {
    parts.push(match[1]);
  }
  return parts;
}

/** Every stylesheet Mapper has text for: inline first, then fetched files. */
function collectCss(result: ScanResult | null, crawl: CrawlResult | null): string {
  const parts: string[] = [];
  if (result !== null) {
    parts.push(...inlineStyles(result.html));
  }
  const bodies = crawl?.bodies ?? {};
  for (const resource of crawl?.resources ?? []) {
    if (resource.kind === "css" && typeof bodies[resource.url] === "string") {
      parts.push(bodies[resource.url] as string);
    }
  }
  return parts.filter((part) => part.trim() !== "").join("\n");
}

export function Design({ session, result, crawl = null }: DesignProps) {
  const css = useMemo(() => collectCss(result, crawl), [result, crawl]);

  const model = useMemo(
    () =>
      buildModel({
        title: result?.title ?? null,
        html: result?.html ?? "",
        css,
        links: result?.links.length ?? 0,
        forms: result?.forms.length ?? 0,
        assets: result?.resources.filter((resource) => resource.kind === "image").length ?? 0,
      }),
    [result, css],
  );

  const associations = useMemo(() => {
    if (crawl === null) {
      return [];
    }
    const names = [...new Set(crawl.components.map((component) => component.name))].slice(0, 60);
    return associateCss(names, css);
  }, [crawl, css]);

  const [activeBreakpoint, setActiveBreakpoint] = useState<string | null>(null);
  const [selectedComponent, setSelectedComponent] = useState<string | null>(null);
  const [contrastBg, setContrastBg] = useState("#ffffff");
  const [contrastFg, setContrastFg] = useState("#1b2430");
  const ratio = contrastRatio(contrastFg, contrastBg);

  const hasData = result !== null || crawl !== null;
  const colorEntries = Object.entries(model.colors);
  const spacingEntries = Object.entries(model.spacingTokens);

  const highlightedRule = useMemo(() => {
    if (selectedComponent === null || css.trim() === "") return null;
    const entry = associations.find((a) => a.component === selectedComponent);
    if (!entry || entry.selectors.length === 0) return null;
    const firstSel = entry.selectors[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = new RegExp(`${firstSel}[^{]*\\{[^}]*\\}`, "i").exec(css);
    return match ? match[0] : `${entry.selectors.join(", ")} { /* matched in stylesheet */ }`;
  }, [selectedComponent, associations, css]);

  if (session === null) {
    return (
      <section className="panel" aria-labelledby="design-title">
        <h1 id="design-title">Design System</h1>
        <p className="panel-note">Start a session to read the layout and style evidence.</p>
      </section>
    );
  }

  return (
    <section className="panel" aria-labelledby="design-title">
      <h1 id="design-title">Design System</h1>
      <p className="panel-note">
        Built from the HTML and stylesheets Mapper fetched. Every entry is evidence, not a claim about the live page.
      </p>

      {!hasData ? (
        <p className="empty-state">No scan data yet. Start a scan on the New scan tab.</p>
      ) : (
        <>
          <section aria-labelledby="design-layout-title">
            <h2 id="design-layout-title">Layout regions</h2>
            {model.sections.length === 0 ? (
              <p className="empty-state">No layout region had evidence.</p>
            ) : (
              <ul className="result-list">
                {model.sections.map((section) => (
                  <li key={`${section.role}-${section.label}`}>
                    <strong>{section.role}</strong>: {section.label}
                    <p className="panel-note">Evidence: {section.evidence.join(", ")}.</p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="design-tokens-title">
            <h2 id="design-tokens-title">Tokens &amp; Export</h2>
            <div className="form-actions">
              <button
                type="button"
                className="button button-secondary"
                onClick={() => downloadFile("mapper-tokens.css", [exportTokensCss(model)], "text/css")}
              >
                Export CSS
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => downloadFile("tailwind-tokens.json", [exportTokensTailwind(model)], "application/json")}
              >
                Export Tailwind
              </button>
              <button
                type="button"
                className="button button-secondary"
                onClick={() => downloadFile("design-tokens.json", [exportTokensJson(model)], "application/json")}
              >
                Export JSON
              </button>
            </div>
            {colorEntries.length === 0 ? (
              <p className="empty-state">No colour token was found in the stylesheets.</p>
            ) : (
              <ul className="result-list">
                {colorEntries.map(([name, value]) => (
                  <li key={name}>
                    <span className="color-swatch" style={{ backgroundColor: value }} aria-hidden="true" />{" "}
                    <strong>{name}</strong>: {value}
                  </li>
                ))}
              </ul>
            )}
            <div className="overview-metric-box">
              <strong>WCAG Contrast Checker</strong>
              <div className="auth-cookie-row">
                <div>
                  <label htmlFor="contrast-fg">Foreground hex</label>
                  <input id="contrast-fg" type="text" value={contrastFg} onChange={(e) => setContrastFg(e.target.value)} />
                </div>
                <div>
                  <label htmlFor="contrast-bg">Background hex</label>
                  <input id="contrast-bg" type="text" value={contrastBg} onChange={(e) => setContrastBg(e.target.value)} />
                </div>
              </div>
              <p className="panel-note">
                Ratio: <strong>{ratio !== null ? `${ratio}:1` : "Invalid hex"}</strong>
                {ratio !== null ? (ratio >= 7 ? " (AAA Pass)" : ratio >= 4.5 ? " (AA Pass)" : " (Fail AA)") : ""}
              </p>
            </div>
            {model.breakpoints.length > 0 ? (
              <div className="breakpoint-switcher">
                <p className="panel-note">Responsive breakpoints (click to inspect):</p>
                <div className="view-toggle">
                  {model.breakpoints.map((bp) => (
                    <button
                      key={bp}
                      type="button"
                      className={`button ${activeBreakpoint === bp ? "button-primary" : "button-secondary"}`}
                      onClick={() => setActiveBreakpoint((cur) => (cur === bp ? null : bp))}
                    >
                      {bp}
                    </button>
                  ))}
                </div>
                {activeBreakpoint !== null ? (
                  <p className="panel-note">
                    Active breakpoint query: <code>@media {activeBreakpoint}</code>
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="panel-note">No breakpoint was found.</p>
            )}
          </section>

          <section aria-labelledby="design-typo-title">
            <h2 id="design-typo-title">Typography & Spacing</h2>
            {model.fontFamilies.length === 0 ? (
              <p className="panel-note">No font-family declaration was found.</p>
            ) : (
              <p className="panel-note">Font families: {model.fontFamilies.join(", ")}.</p>
            )}
            {model.fontSizes.length > 0 ? (
              <p className="panel-note">Font sizes: {model.fontSizes.join(", ")}.</p>
            ) : null}
            {spacingEntries.length > 0 ? (
              <ul className="result-list">
                {spacingEntries.map(([name, value]) => (
                  <li key={name}>
                    <strong>{name}</strong>: {value}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="panel-note">No spacing or radius CSS variable was found.</p>
            )}
          </section>

          <section aria-labelledby="design-assoc-title">
            <h2 id="design-assoc-title">Components and rules</h2>
            {associations.length === 0 ? (
              <p className="empty-state">No component-to-rule link had evidence.</p>
            ) : (
              <ul className="result-list">
                {associations.slice(0, 40).map((entry) => (
                  <li key={entry.component}>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() =>
                        setSelectedComponent((cur) => (cur === entry.component ? null : entry.component))
                      }
                    >
                      <strong>{entry.component}</strong>
                    </button>
                    <p className="panel-note">
                      {entry.selectors.length > 0 ? `Selectors: ${entry.selectors.join(", ")}.` : "No direct rule matched."}
                    </p>
                    {selectedComponent === entry.component && highlightedRule !== null ? (
                      <pre className="code-preview">{highlightedRule}</pre>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </section>
  );
}

import { ScopeChip, chipLabel } from "./ScopeChip.tsx";
import type { SessionView } from "../session.ts";

export type TabId =
  | "overview"
  | "new"
  | "structure"
  | "visual"
  | "resources"
  | "endpoints"
  | "technology"
  | "design"
  | "findings"
  | "history"
  | "reports"
  | "help";

const TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "new", label: "New scan" },
  { id: "structure", label: "Structure" },
  { id: "visual", label: "Visual" },
  { id: "resources", label: "Resources" },
  { id: "endpoints", label: "Endpoints" },
  { id: "technology", label: "Technology" },
  { id: "design", label: "Design" },
  { id: "findings", label: "Findings" },
  { id: "history", label: "Scan History" },
  { id: "reports", label: "Reports" },
  { id: "help", label: "Help" },
];

interface TopNavProps {
  tab: TabId;
  onTab: (tab: TabId) => void;
  session: SessionView | null;
  onOpenPalette?: () => void;
  onOpenGlobalSearch?: () => void;
  onOpenWorkbench?: () => void;
  onToggleAiChat?: () => void;
  aiChatOpen?: boolean;
  theme?: "light" | "dark";
  onToggleTheme?: () => void;
}

export function TopNav({
  tab,
  onTab,
  session,
  onOpenPalette,
  onOpenGlobalSearch,
  onOpenWorkbench,
  onToggleAiChat,
  aiChatOpen = false,
  theme = "light",
  onToggleTheme,
}: TopNavProps) {
  return (
    <header className="top-nav">
      <div className="brand">
        <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
          <circle cx="16" cy="16" r="5" fill="#477DAF" />
          <circle cx="6" cy="7" r="2.5" fill="#477DAF" />
          <circle cx="26" cy="6" r="2.5" fill="#477DAF" />
          <circle cx="27" cy="26" r="2.5" fill="#477DAF" />
          <g stroke="#477DAF" strokeWidth="1.8" strokeLinecap="round">
            <line x1="13" y1="13" x2="8" y2="9" />
            <line x1="19" y1="13" x2="24" y2="8" />
            <line x1="19" y1="20" x2="25" y2="24" />
          </g>
        </svg>
        <span className="brand-name">Mapper</span>
      </div>

      <nav aria-label="Main">
        <ul className="tabs">
          {TABS.map((entry) => (
            <li key={entry.id}>
              <button
                type="button"
                className={`tab ${tab === entry.id ? "tab-active" : ""}`}
                aria-current={tab === entry.id ? "page" : undefined}
                onClick={() => onTab(entry.id)}
              >
                {entry.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <div className="nav-scope" aria-label={chipLabel(session)}>
        {onOpenPalette ? (
          <button
            type="button"
            className="nav-search-btn"
            onClick={onOpenPalette}
            aria-label="Open command palette (Ctrl+K)"
            title="Quick jump (Ctrl+K)"
          >
            Jump… <kbd>Ctrl+K</kbd>
          </button>
        ) : null}
        {onOpenGlobalSearch ? (
          <button
            type="button"
            className="nav-search-btn"
            onClick={onOpenGlobalSearch}
            title="Global Evidence Search (Ctrl+Shift+F)"
          >
            Search
          </button>
        ) : null}
        {onOpenWorkbench ? (
          <button
            type="button"
            className="nav-search-btn"
            onClick={onOpenWorkbench}
            title="Open Analyst Decoder & Security Workbench (Ctrl+Shift+D)"
          >
            Workbench
          </button>
        ) : null}
        {onToggleAiChat ? (
          <button
            type="button"
            className="nav-search-btn"
            aria-pressed={aiChatOpen}
            onClick={onToggleAiChat}
            title="Toggle optional BYOK AI Side-Chat (Ctrl+Shift+A)"
          >
            {aiChatOpen ? "Hide AI" : "AI Chat"}
          </button>
        ) : null}
        {onToggleTheme ? (
          <button
            type="button"
            className="nav-search-btn"
            onClick={onToggleTheme}
            title="Switch light / dark theme"
          >
            {theme === "dark" ? "Light" : "Dark"}
          </button>
        ) : null}
        <ScopeChip session={session} />
      </div>
    </header>
  );
}

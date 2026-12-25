import { CopyButton } from "../components/CopyButton.tsx";
import {
  FIRST_RUN_NOTE,
  GLOSSARY_ITEMS,
  HELP_INTRO,
  HELP_SECTIONS,
  OPERATOR_GUIDE_SECTIONS,
  PLATFORM_HELP_SECTIONS,
  RELEASE_NOTE_SUMMARY,
} from "../helpContent.ts";

export function Help() {
  return (
    <section className="panel panel-wide" aria-labelledby="help-title">
      <h1 id="help-title">Help: Operator Guide, Glossary &amp; Scope</h1>
      <p className="panel-note">{HELP_INTRO}</p>

      {OPERATOR_GUIDE_SECTIONS.map((section, index) => (
        <section key={section.title} className="help-section" aria-labelledby={`help-op-${index}`}>
          <h2 id={`help-op-${index}`}>{section.title}</h2>
          {section.paragraphs.map((text) => (
            <p key={text}>{text}</p>
          ))}
          {section.steps === undefined ? null : (
            <ol className="help-steps">
              {section.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
        </section>
      ))}

      <section className="help-section" aria-labelledby="help-glossary">
        <h2 id="help-glossary">Glossary</h2>
        <dl className="glossary-grid">
          {GLOSSARY_ITEMS.map((item) => (
            <div key={item.term} className="glossary-item">
              <dt>{item.term}</dt>
              <dd>{item.meaning}</dd>
            </div>
          ))}
        </dl>
      </section>

      {HELP_SECTIONS.map((section, index) => (
        <section key={section.title} className="help-section" aria-labelledby={`help-section-${index}`}>
          <h2 id={`help-section-${index}`}>{section.title}</h2>
          {section.paragraphs.map((text) => (
            <p key={text}>{text}</p>
          ))}
          {section.steps === undefined ? null : (
            <ol className="help-steps">
              {section.steps.map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
        </section>
      ))}

      <details className="advanced-section">
        <summary>Desktop troubleshooting &amp; OS flags (Linux / Windows)</summary>
        {PLATFORM_HELP_SECTIONS.map((section, index) => (
          <section key={section.title} className="help-section" aria-labelledby={`help-platform-${index}`}>
            <h2 id={`help-platform-${index}`}>{section.title}</h2>
            {section.paragraphs.map((text) => (
              <p key={text}>{text}</p>
            ))}
            {section.steps === undefined ? null : (
              <ol className="help-steps">
                {section.steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            )}
            {section.commands === undefined ? null : (
              <ul className="result-list">
                {section.commands.map((item) => (
                  <li key={item.command} className="resource-row">
                    <span>
                      <strong>{item.label}:</strong> <code>{item.command}</code>
                    </span>
                    <CopyButton label="Copy" value={item.command} />
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </details>

      <section className="help-section" aria-labelledby="help-first-run">
        <h2 id="help-first-run">First run</h2>
        <p>{FIRST_RUN_NOTE}</p>
      </section>

      <section className="help-section" aria-labelledby="help-release">
        <h2 id="help-release">Release note</h2>
        <ul className="help-list">
          {RELEASE_NOTE_SUMMARY.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <p className="panel-note">Full notes: docs/release-notes.md</p>
      </section>
    </section>
  );
}

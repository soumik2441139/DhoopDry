import { Sparkles } from "lucide-react";
import { useDryingAdvisor } from "./services/advisor";
import { message, type S } from "./services/api";
import { playFeedback } from "./services/feedback";

const topics = [
  ["comparison", "Compare my spots"],
  ["sunlight", "What changes the sunlight?"],
  ["rain", "How likely is rain?"],
  ["reliability", "How reliable is this?"],
] as const;

export function Advisor({ result }: { result: S["ComparisonResult"] }) {
  const advisor = useDryingAdvisor(result.advisor_reference);
  const response = advisor.response;
  const pending = advisor.status === "loading";

  return (
    <section className="panel advisor-panel" id="advisor">
      <h1><Sparkles aria-hidden="true" /> Drying Advisor</h1>
      <p>{result.comparison.explanation}</p>
      {advisor.status === "disabled" ? (
        <p>
          Advisor evidence is unavailable for this forecast. Enable Advisor
          explanations in Spots and run a new forecast.
        </p>
      ) : (
        <>
          <div className="advisor-topics" aria-label="Suggested questions">
            {topics.map(([topic, label]) => (
              <button key={topic} type="button" disabled={pending} onClick={async () => {
                const reply = await advisor.ask({ topic });
                if (reply) playFeedback("advisor");
              }}>
                {label}
              </button>
            ))}
          </div>
          {pending && (
            <div>
              <p role="status">Checking the forecast evidence…</p>
              <button type="button" onClick={advisor.cancel}>Cancel</button>
            </div>
          )}
          {advisor.status === "error" && <p role="alert">{message(advisor.error)}</p>}
          {response && (
            <div className="advisor-response" aria-live="polite">
              <h2>{response.generation_source === "bedrock" ? "AI explanation" : "Forecast explanation"}</h2>
              <p>{response.summary}</p>
              <ul>{response.reasons.map((reason) => <li key={reason.evidence_id}>{reason.text}</li>)}</ul>
              <p>{response.uncertainty}</p>
              {response.warnings.length > 0 && (
                <ul>{response.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
              )}
              <h3>What you can do</h3>
              <ul>{response.actions.map((action) => <li key={action}>{action}</li>)}</ul>
            </div>
          )}
        </>
      )}
      <a className="inline-link" href="#recommendation">Back to the drying window</a>
    </section>
  );
}

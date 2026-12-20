import { useState } from "react";
import { createRoot } from "react-dom/client";
import { useDryingAdvisor } from "../../src/services/advisor";

function Harness() {
  const [reference, setReference] = useState<string>();
  const advisor = useDryingAdvisor(reference);
  return <section aria-label="Advisor hook test">
    <button onClick={() => setReference("a".repeat(32))}>Set first analysis</button>
    <button onClick={() => setReference("b".repeat(32))}>Set second analysis</button>
    <button onClick={() => { void advisor.ask({ topic: "reliability" }); void advisor.ask({ topic: "reliability" }); }}>
      Ask about evidence
    </button>
    <output data-testid="advisor-hook-state">{advisor.status}</output>
    <output data-testid="advisor-hook-source">{advisor.response?.generation_source}</output>
  </section>;
}

const target = document.createElement("div");
document.body.prepend(target);
createRoot(target).render(<Harness />);

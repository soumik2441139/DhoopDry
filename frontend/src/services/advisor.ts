import { useCallback, useEffect, useRef, useState } from "react";
import { requestAdvisor, type S } from "./api";

type Question = Omit<S["AdvisorRequest"], "analysis_reference">;
type State =
  | { status: "disabled" | "idle" | "loading"; response?: never; error?: never }
  | { status: "ready"; response: S["AdvisorResponse"]; error?: never }
  | { status: "error"; response?: never; error: unknown };

export function useDryingAdvisor(reference: string | null | undefined) {
  const [view, setView] = useState<{ reference: typeof reference; state: State }>();
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, [reference]);

  const ask = useCallback(async (input: Question = {}) => {
    if (!reference || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setView({ reference, state: { status: "loading" } });
    try {
      const response = await requestAdvisor({ ...input, analysis_reference: reference }, controller.signal);
      if (!controller.signal.aborted) {
        setView({ reference, state: { status: "ready", response } });
        return response;
      }
    } catch (error) {
      if (!controller.signal.aborted) setView({ reference, state: { status: "error", error } });
    } finally {
      if (active.current === controller) active.current = null;
    }
  }, [reference]);
  const state: State = view && view.reference === reference ? view.state : { status: reference ? "idle" : "disabled" };
  const cancel = () => {
    active.current?.abort();
    active.current = null;
    setView(undefined);
  };
  return { ...state, ask, cancel };
}

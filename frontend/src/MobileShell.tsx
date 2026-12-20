import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  ChartNoAxesColumn,
  Clock3,
  House,
  MapPin,
  Moon,
  ScanLine,
  Sparkles,
  Sun,
} from "lucide-react";

const sections = [
  "splash",
  "welcome",
  "location",
  "spots",
  "shade",
  "recommendation",
  "comparison",
  "hourly",
  "sunlight",
  "advisor",
  "evidence",
] as const;
export type Section = (typeof sections)[number];
export const forecastSection = (section: Section) =>
  section === "recommendation" ||
  section === "comparison" ||
  section === "hourly" ||
  section === "sunlight" ||
  section === "advisor";

function currentSection(): Section {
  if (window.location.hash === "#spot-map") return "location";
  return (
    sections.find((section) => `#${section}` === window.location.hash) ??
    (Capacitor.getPlatform() === "android" ? "splash" : "welcome")
  );
}

export function useSection() {
  const [section, setSection] = useState(currentSection);
  useEffect(() => {
    const sync = () => setSection(currentSection());
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const go = (next: Section) => {
    if (currentSection() !== next) window.location.hash = next;
    setSection(next);
  };
  return [section, go] as const;
}

export function MobileHeader({
  method,
  onMethod,
}: {
  method: boolean;
  onMethod: () => void;
}) {
  const [dark, setDark] = useState(false);
  return (
    <header className="app-header">
      <div className="wrap header-inner">
        <a className="logo" href="#welcome">
          <Sun aria-hidden="true" /> DhoopDry
        </a>
        <div className="header-tools">
          <button type="button" className="header-method" onClick={onMethod}>
            {method ? "Back to planner" : "Method & evidence"}
          </button>
          <button
            type="button"
            className="theme-button"
            aria-label="Night theme"
            aria-pressed={dark}
            onClick={() => {
              document.documentElement.classList.toggle("night-theme", !dark);
              setDark(!dark);
            }}
          >
            {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          </button>
        </div>
      </div>
    </header>
  );
}

export function MobileNavigation({
  section,
  result,
}: {
  section: Section;
  result: boolean;
}) {
  const plannerLinks = [
    { id: "location", label: "Location", icon: MapPin },
    { id: "spots", label: "Spots", icon: House },
    { id: "shade", label: "Shade", icon: ScanLine },
  ];
  const forecastLinks = [
    { id: "spots", label: "Planner", icon: House },
    { id: "recommendation", label: "Window", icon: Sun },
    { id: "comparison", label: "Compare", icon: ChartNoAxesColumn },
    { id: "hourly", label: "Hourly", icon: Clock3 },
    { id: "advisor", label: "Advisor", icon: Sparkles },
  ];
  const links =
    result && forecastSection(section)
      ? forecastLinks
      : result
        ? [...plannerLinks, forecastLinks[1]]
        : plannerLinks;
  return (
    <nav className="mobile-navigation" aria-label="Mobile navigation">
      {links.map(({ id, label, icon: Icon }) => (
        <a
          href={`#${id}`}
          key={id}
          aria-current={
            section === id || (section === "sunlight" && id === "hourly")
              ? "location"
              : undefined
          }
        >
          <Icon size={20} aria-hidden="true" />
          {label}
        </a>
      ))}
    </nav>
  );
}

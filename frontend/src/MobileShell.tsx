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
  Bookmark,
  ArrowLeft,
  Info,
} from "lucide-react";

const sections = [
  "splash",
  "welcome",
  "location",
  "spots",
  "shade",
  "skyscan",
  "horizon",
  "recommendation",
  "details",
  "comparison",
  "hourly",
  "sunlight",
  "advisor",
  "saved",
  "evidence",
] as const;
export type Section = (typeof sections)[number];
export const forecastSection = (section: Section) =>
  section === "recommendation" ||
  section === "details" ||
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
  section,
  method,
  onMethod,
}: {
  section: Section;
  method: boolean;
  onMethod: () => void;
}) {
  const [dark, setDark] = useState(false);
  const screenHeading: Partial<Record<Section, [string, Section]>> = {
    location: ["Select location", "welcome"],
    spots: ["Add drying spot", "location"],
    shade: ["Shade assessment", "spots"],
    skyscan: ["SkyScan", "shade"],
    horizon: ["Horizon profile", "shade"],
    details: ["Recommendation details", "recommendation"],
    comparison: ["Compare spots", "recommendation"],
    hourly: ["Hourly forecast", "recommendation"],
    sunlight: ["Sunlight explorer", "hourly"],
    advisor: ["Drying Advisor", "recommendation"],
    saved: ["Saved spots", "spots"],
  };
  const heading = screenHeading[section];
  return (
    <header className={heading ? "app-header stitch-contextual-header" : "app-header"}>
      <div className="wrap header-inner">
        <a className="logo" href="#welcome">
          <Sun aria-hidden="true" /> DhoopDry
        </a>
        {heading && (
          <div className="stitch-header-title">
            <a href={`#${heading[1]}`} aria-label="Previous screen">
              <ArrowLeft size={21} aria-hidden="true" />
            </a>
            <span>{heading[0]}</span>
          </div>
        )}
        <div className="header-tools">
          <button type="button" className="header-method" onClick={onMethod}
            aria-label={method ? "Back to planner" : "Method & evidence"}>
            <span>{method ? "Back to planner" : "Method & evidence"}</span>
            <Info size={20} aria-hidden="true" />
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
    { id: "saved", label: "Saved", icon: Bookmark },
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
            section === id ||
            (section === "sunlight" && id === "hourly") ||
            (section === "details" && id === "recommendation") ||
            ((section === "skyscan" || section === "horizon") && id === "shade")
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

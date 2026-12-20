import { ArrowRight } from "lucide-react";
import onboardingIllustration from "./stitch-onboarding.svg";
import processingIllustration from "./stitch-processing.svg";
import splashIllustration from "./stitch-splash.svg";

export function StitchSplash() {
  return (
    <section className="stitch-splash">
      <div className="stitch-splash-card">
        <img src={splashIllustration} alt="" />
        <h1>DhoopDry</h1>
        <p>Make every hour of sunlight count.</p>
        <a className="action-link" href="#welcome">
          Continue to onboarding <ArrowRight aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}

export function StitchOnboarding() {
  return (
    <div className="stitch-onboarding">
      <div className="stitch-onboarding-content">
        <figure>
          <img src={onboardingIllustration} alt="Sunlight reaches the rooftop and balcony while a nearby building shades the courtyard." />
        </figure>
        <div>
          <h1 tabIndex={-1}>Same weather. Different sunlight.</h1>
          <p>
            A rooftop, balcony, and courtyard can get completely different winter
            sun just metres apart. DhoopDry finds the best spot and window around
            your home.
          </p>
        </div>
      </div>
      <a className="action-link" href="#location">
        Continue <ArrowRight aria-hidden="true" />
      </a>
    </div>
  );
}

export function StitchProcessing({ spotCount }: { spotCount: number }) {
  return (
    <div className="stitch-processing">
      <img src={processingIllustration} alt="" />
      <h1>Evaluating your {spotCount === 1 ? "drying spot" : `${spotCount} drying spots`}</h1>
    </div>
  );
}

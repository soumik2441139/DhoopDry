# Physical device verification

**Blocked.** This Windows workspace has no attached, controllable physical Android or iPhone. The candidate's Playwright coverage uses Chromium viewport emulation, mock camera streams and synthetic orientation events. It cannot establish phone sensor or camera behavior.

For the first Android Chrome run, record the model, Android and Chrome versions, revision, URL, and whether the phone was in portrait. Check camera and location grant and denial, rear lens selection, heading and elevation against an independent reference, rejection of unstable or flat readings, manual correction, deletion, undo, confirmed clear, saved profile review, submission, reuse in comparison, camera release when exiting or backgrounding, and rotation cleanup. Record approximate angle differences and any failed or unavailable checks. Repeat the browser-specific permission and lifecycle checks on iPhone Safari when a device is available.

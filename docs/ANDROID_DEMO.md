# DhoopDry Android demo

The Android app packages the existing React planner using Capacitor 8. It runs the same SkyScan review, hourly results and per-spot geometry controls as the web app. The app uses the staging HTTPS API through the Android HTTP bridge. Normal website requests keep the existing browser transport and CORS policy. Only forecast API calls use the native transport. The app serves bundled screens locally, and requests camera and foreground location only on user action.

## Build and install

Use Node 22, JDK 21, Android SDK Platform 36, Platform Tools and Build Tools 36.0.0. Point `ANDROID_HOME` and `JAVA_HOME` at those installations. On Windows, run from the repository root:

```powershell
Push-Location frontend
npm ci
npm run android:sync
Set-Location android
.\gradlew.bat assembleDebug
adb install -r .\app\build\outputs\apk\debug\app-debug.apk
Pop-Location
```

On Linux and macOS use `./gradlew assembleDebug` from `frontend/android`. `android:sync` builds the staging React bundle and copies it into the native project. The APK uses a local Android debug signature for sideloading. Android 7 or later is the native minimum. The Android HTTP bridge and compatible request deadlines support WebViews without newer AbortSignal helpers. Use `assembleRelease` for the non-debug unsigned APK. Sign it with the owner's approved release keystore after the final integration commit. Check the exact artifact with `apksigner verify --verbose --print-certs` and `Get-FileHash -Algorithm SHA256`.

The default base URL in `frontend/.env.staging` points to the existing Mumbai staging API. City selection and coordinate entry work when the basemap is unavailable. A map-enabled APK needs the Android-scoped key for the exact signing certificate. The application identifies itself on map requests using its package and public certificate fingerprint. [Configuration and functional interfaces](handoff/SOUMIK_SAGNIK_FUNCTIONAL_CONTRACT.md#android-configuration)

## Physical device acceptance

1. With a physical phone connected, run `adb devices -l`, install the APK, and open **DhoopDry**. Start with the city selector and keep Rooftop and Balcony checked.
2. Tap **Locate me** and deny the first prompt. Check that a city or coordinates remain available. Enable location in app settings and repeat. Try both approximate and precise location where the device offers them.
3. Open **SkyScan** for one spot. Deny camera permission and save a manual bearing. Enable the camera and start **Camera & compass**. Hold the phone upright and compare the approximate heading to a known reference away from steel or electronics. Verify the handedness of heading and elevation before applying. The app can offer manual bearings on devices with unavailable or unstable sensors.
4. Review at least two distinct directions, save them, and apply the profile. Compare the spots and scrub the forecast hour. Confirm that the hourly figure responds, and that the separately labelled best-window score remains fixed when scrubbing. Run the same request again to exercise profile reuse in the same planner session. Use a surveyed site or clearly identify test angles in a demonstration.
5. Use Android Back from the preview and from results. Check that preview stops and that the planner inputs remain available. Test Home and return, and check the keyboard and system bars on a narrow screen. An Android process restart opens a fresh planner session.

Camera frames stay on the device during preview. The profile request sends reviewed angles, spot location and uncertainty. Android uses its rotation vector and geomagnetic declination where supported. Compare readings against an independent true-north direction and known angles. The local edge detection can suggest an aiming direction. Its suggestions require confirmation. The separate solar-projection helper requires a measured field of view and calibrated orientation before overlay use.

## Record the submission

| Time | Show |
| --- | --- |
| 0:00–0:25 | Launch the APK. Introduce the same-home rooftop versus balcony decision. Select a city. |
| 0:25–1:05 | Open SkyScan for one spot. Show the live camera preview if tested on the recording device. Review approximate or manual samples and apply them. |
| 1:05–1:50 | Retrieve real weather. Show the timeline, forecast window, and why local shade can change the result. Let the comparison report a tie when the evidence warrants it. |
| 1:50–2:20 | Show the separate local [two-city Copernicus rehearsal](DEPLOYMENT.md#local-terrain-release-rehearsal), its attribution, a changed hourly result and an uncovered point. |
| 2:20–2:50 | Explain API Gateway, Lambda, DynamoDB and hosted Amplify. State that the index compares conditions and field measurements are pending. |

Use the [submission package](HACKATHON_SUBMISSION.md) for the write-up and checklist. The organizer requires a public repository, a short write-up, a public or unlisted YouTube video under three minutes, and AWS Builder Center student verification. The deadline is midnight IST at the end of December 20, 2026. [Official rules](https://www.wemakedevs.org/aws/winter/rules) · [Organizer schedule](https://www.wemakedevs.org/aws/winter)

## Cloud release decision

The APK can connect to the existing AWS application without a cloud change. The science candidate in [PR #11](https://github.com/soumik2441139/DhoopDry/pull/11) is a separate backend approval. The live deployment still requires approval to publish and activate a terrain image. The proposed operation is a reviewed `DhoopDryCore` Lambda image change in Mumbai with the read-only, checksummed Delhi and Bhubaneswar catalog. The asset adds about 89 MB of image storage and terrain invocations can add compute time. It requires no additional buckets, S3 uploads, or runtime IAM grants. Review the existing execution role and scan the exact ECR digest including bundled native libraries. After separate approval, use the [deployment and rollback procedure](DEPLOYMENT.md#local-terrain-release-rehearsal), retain the active digest, and test both included cities, uncovered points and manual SkyScan. Restore the retained digest if those checks fail.

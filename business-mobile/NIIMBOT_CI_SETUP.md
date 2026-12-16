# Business iOS — NIIMBOT SDK 4.0.3 private build input

The six licensed vendor files already have a private Google Drive backup. Never commit or publish those libraries/fonts, even temporarily. Do not share the SDK folder with anyone-with-link.

## One-time setup (account owner)
1. In Google Cloud Console, enable the Google Drive API in a project you control. Create a dedicated service account for the NIIMBOT build; no project IAM roles or domain-wide delegation are necessary. Create a JSON key if your organization permits it.
2. Share only the private SDK folder (the folder containing Libs, font, Headers) with that service account email as Viewer. Keep general access Restricted. Do not grant access to the project backup or My Drive root.
3. In Codemagic's existing CRM-RMA-PANEL application, open Environment variables. Create group `business_niimbot`, and add both variables as Secret:
   - `NIIMBOT_DRIVE_SERVICE_ACCOUNT_JSON`: entire service-account key JSON from step 1.
   - `NIIMBOT_DRIVE_SDK_FOLDER_ID`: ID of the private SDK folder from its Drive URL.
   Never send the key in chat, paste it into a GitHub file, or expose it in logs.
4. Trigger only `caliskan-business-ios-testflight`, using the existing Business release marker / Codemagic API or the Codemagic UI. The workflow loads this group; the Android, B2B, and Dukkan workflows are unchanged.

The restore script obtains a short-lived Drive read-only OAuth access token, locates exactly six named files within the authorized folder, checks their sizes, and restores them in the temporary build checkout. It runs the existing official SDK preparation/verification and copies the Expo module into Business. A missing credential, unreadable file, or size mismatch fails the SDK restore step before native prebuild; it will never silently ship Business without printer support.

Required files: Libs/JCAPI.a, Libs/JCLPAPI.a, Libs/libSkiaRenderLibrary.a, font/FONT.json, font/ZT001.ttf, font/ZT002.otf.

For a trusted local build, an extracted SDK directory can instead be passed via `NIIMBOT_IOS_SDK_DIR`. The app bundle is `com.caliskangroup.business`. A successful build and TestFlight upload still require a physical D110-M smoke test (pair, assign barcode, confirm printed 40×12 mm Code128 label, scan it back).

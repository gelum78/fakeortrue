# Fake or True — iOS & Android app (Expo SDK 58)

Calls the live API on https://fakeortrue.app (`/api/check-image`, `/api/check-news`, `/api/analyze-claim`). No keys in the app.

```
src/app/_layout.tsx      Stack navigator
src/app/index.tsx        Check screen (Photo / News tabs)
src/app/about.tsx        How it works, privacy, contact
src/components/          Logo, ResultView, ShareCard (1080x1350 share image)
src/lib/api.ts           API client, error messages
src/lib/image.ts         Sends the original file when <= 3.2 MB (keeps EXIF/C2PA), else resizes to JPEG
```

IDs: iOS bundle `app.fakeortrue`, Android package `app.fakeortrue`.

## Run

```
npm install
npx expo start          # Expo Go on the phone (scan the QR code)
npm run typecheck && npm run lint
```

## Build & publish (EAS, in the cloud)

```
npx eas-cli@latest login
npx eas-cli@latest init                      # links the project, writes extra.eas.projectId
npx eas-cli@latest build -p android --profile preview      # installable APK for testing
npx eas-cli@latest build -p all --profile production       # store builds
npx eas-cli@latest submit -p ios / -p android
```

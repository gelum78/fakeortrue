// Content shared from another app arrives as a deep link (fakeortrue://dataUrl=fakeortrueShareKey...).
// Send it to the check screen, where expo-share-intent hands over the shared link, text, photo or video.
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  try {
    if (path.includes('dataUrl=fakeortrueShareKey')) return '/';
  } catch {}
  return path;
}

import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { localUri } from './localFile';

// The API accepts up to ~3.3 MB of image data. Below that we send the original
// file untouched, so camera data (EXIF) and Content Credentials (C2PA) survive.
const MAX_BYTES = 3.2 * 1024 * 1024;
const OK_TYPES = /^image\/(jpeg|png|webp)$/i;

export type PickedImage = { uri: string; mimeType?: string | null; fileSize?: number | null; width: number; height: number };

async function readBase64(uri: string): Promise<{ b64: string; size: number }> {
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    const dataUrl: string = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
    return { b64: dataUrl.replace(/^data:[^;]+;base64,/, ''), size: blob.size };
  }
  const f = new File(uri);
  return { b64: await f.base64(), size: f.size };
}

async function shrink(img: PickedImage): Promise<string> {
  const side = 1800;
  const ctx = ImageManipulator.manipulate(img.uri);
  if (Math.max(img.width, img.height) > side) {
    ctx.resize(img.width >= img.height ? { width: side } : { height: side });
  }
  const ref = await ctx.renderAsync();
  const out = await ref.saveAsync({ format: SaveFormat.JPEG, compress: 0.88, base64: true });
  if (!out.base64) throw new Error('encode_failed');
  return 'data:image/jpeg;base64,' + out.base64;
}

/** Returns a data URL ready for /api/check-image, and whether the original file was kept. */
export async function prepareImage(picked: PickedImage): Promise<{ dataUrl: string; original: boolean }> {
  const img = { ...picked, uri: await localUri(picked.uri, 'image') };
  const type = img.mimeType || '';
  const typeOk = OK_TYPES.test(type) || (!type && /\.(jpe?g|png|webp)$/i.test(img.uri));
  if (typeOk && (img.fileSize == null || img.fileSize <= MAX_BYTES)) {
    const { b64, size } = await readBase64(img.uri);
    if (size <= MAX_BYTES) {
      return { dataUrl: `data:${type || 'image/jpeg'};base64,${b64}`, original: true };
    }
  }
  // HEIC/HEIF or too large: re-encode as JPEG (metadata is lost, the AI check still works).
  return { dataUrl: await shrink(img), original: false };
}

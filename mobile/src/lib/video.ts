import { Platform } from 'react-native';
import * as LegacyFS from 'expo-file-system/legacy';
import { ApiError, postJson, runCheck, type CheckResult } from './api';
import { localUri } from './localFile';

export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const MAX_VIDEO_MS = 61 * 1000;

export type PickedVideo = { uri: string; mimeType?: string | null; fileSize?: number | null; duration?: number | null; fileName?: string | null };

function videoType(v: PickedVideo): string | null {
  const t = (v.mimeType || '').toLowerCase();
  if (t === 'video/mp4' || t === 'video/quicktime' || t === 'video/webm') return t;
  const name = (v.fileName || v.uri).toLowerCase();
  if (/\.mp4(\?|$)/.test(name) || /\.m4v(\?|$)/.test(name)) return 'video/mp4';
  if (/\.mov(\?|$)/.test(name)) return 'video/quicktime';
  if (/\.webm(\?|$)/.test(name)) return 'video/webm';
  return t.startsWith('video/') ? 'video/mp4' : null;
}

/** Problem with the picked video that the user must fix, or null if it can be checked. */
export function videoProblem(v: PickedVideo): string | null {
  if (!videoType(v)) return 'Please choose an MP4, MOV or WebM video.';
  if (v.duration != null && v.duration > MAX_VIDEO_MS) return 'That video is longer than 1 minute. Please trim it or choose a shorter one.';
  if (v.fileSize != null && v.fileSize > MAX_VIDEO_BYTES) return 'That video is too large (max 50 MB).';
  return null;
}

async function upload(uploadUrl: string, v: PickedVideo, type: string) {
  if (Platform.OS === 'web') {
    const blob = await (await fetch(v.uri)).blob();
    const r = await fetch(uploadUrl, { method: 'PUT', headers: { 'Content-Type': type }, body: blob });
    if (!r.ok) throw new ApiError(r.status, 'The upload failed. Please try again.');
    return;
  }
  const r = await LegacyFS.uploadAsync(uploadUrl, await localUri(v.uri, v.fileName || 'video.mp4'), {
    httpMethod: 'PUT',
    uploadType: LegacyFS.FileSystemUploadType.BINARY_CONTENT,
    headers: { 'Content-Type': type },
  });
  if (r.status < 200 || r.status >= 300) throw new ApiError(r.status, 'The upload failed. Please try again.');
}

export async function checkVideo(v: PickedVideo, onStage?: (s: 'upload' | 'check') => void): Promise<CheckResult> {
  const type = videoType(v);
  if (!type) throw new ApiError(415, 'Please choose an MP4, MOV or WebM video.');
  onStage?.('upload');
  const { uploadUrl, pathname } = await postJson<{ uploadUrl: string; pathname: string }>(
    '/api/video-upload',
    { contentType: type, size: v.fileSize || 0 },
    15000,
  );
  await upload(uploadUrl, v, type);
  onStage?.('check');
  return runCheck('video', { pathname });
}

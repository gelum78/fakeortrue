import { Platform } from 'react-native';
import * as LegacyFS from 'expo-file-system/legacy';

/** Files shared from other Android apps can arrive as content:// URIs: copy them to the cache first. */
export async function localUri(uri: string, name = 'shared'): Promise<string> {
  if (Platform.OS !== 'android' || !uri.startsWith('content://')) return uri;
  const dest = `${LegacyFS.cacheDirectory}${Date.now()}-${name.replace(/[^\w.-]/g, '_')}`;
  await LegacyFS.copyAsync({ from: uri, to: dest });
  return dest;
}

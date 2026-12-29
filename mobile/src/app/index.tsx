import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Link } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useShareIntentContext } from 'expo-share-intent';
import { AnimatedWordmark } from '../components/AnimatedLogo';
import { ResultView } from '../components/ResultView';
import { ApiError, runCheck, type CheckKind, type CheckResult } from '../lib/api';
import { prepareImage, type PickedImage } from '../lib/image';
import { checkVideo, videoProblem, type PickedVideo } from '../lib/video';
import { C } from '../theme';

type Tab = 'photo' | 'video' | 'link' | 'news';
type Shown = { r: CheckResult; kind: CheckKind };
type Busy = CheckKind | 'upload' | 'caption' | 'caption-deep' | null;

const TABS: { id: Tab; label: string }[] = [
  { id: 'photo', label: 'Photo' },
  { id: 'video', label: 'Video' },
  { id: 'link', label: 'Link' },
  { id: 'news', label: 'News' },
];

function lang() {
  try {
    return (Intl.DateTimeFormat().resolvedOptions().locale || 'en').slice(0, 2);
  } catch {
    return 'en';
  }
}

function fmtDuration(ms?: number | null) {
  if (!ms) return '';
  const sec = Math.round(ms / 1000);
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

export default function CheckScreen() {
  const [tab, setTab] = useState<Tab>('photo');
  const [image, setImage] = useState<PickedImage | null>(null);
  const [video, setVideo] = useState<PickedVideo | null>(null);
  const [url, setUrl] = useState('');
  const [claim, setClaim] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [msg, setMsg] = useState('');
  const [result, setResult] = useState<Shown | null>(null);
  const [caption, setCaption] = useState<Shown | null>(null);
  const [captionMsg, setCaptionMsg] = useState('');
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const [pending, setPending] = useState<CheckKind | null>(null);
  const { hasShareIntent, shareIntent, resetShareIntent } = useShareIntentContext();

  // Something was shared to Fake or True from another app: fill the right tab and start the check.
  /* eslint-disable react-hooks/set-state-in-effect -- reacting to an external share event */
  useEffect(() => {
    if (!hasShareIntent || busy) return;
    const f = shareIntent.files?.[0];
    const text = (shareIntent.text || '').trim();
    const link = shareIntent.webUrl || (text.match(/https?:\/\/[^\s<>"']+/i) || [])[0] || '';
    reset();
    if (f && /^image\//i.test(f.mimeType || '')) {
      setTab('photo');
      setImage({ uri: f.path, mimeType: f.mimeType, fileSize: f.size, width: f.width || 0, height: f.height || 0 });
      setPending('photo');
    } else if (f && /^video\//i.test(f.mimeType || '')) {
      const v: PickedVideo = { uri: f.path, mimeType: f.mimeType, fileSize: f.size, duration: f.duration, fileName: f.fileName };
      setTab('video');
      setVideo(v);
      const problem = videoProblem(v);
      if (problem) setMsg(problem);
      else setPending('video');
    } else if (link && /(tiktok\.com|instagram\.com|facebook\.com|fb\.watch|fb\.com|x\.com|twitter\.com|youtube\.com|youtu\.be)/i.test(link)) {
      setTab('link');
      setUrl(link);
      setPending('link');
    } else if (text.length >= 8) {
      setTab('news');
      setClaim(text.slice(0, 1000));
      setPending('news');
    } else if (f) {
      setMsg('This kind of file cannot be checked. Share a photo, a video, a link or a piece of text.');
    }
    resetShareIntent();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasShareIntent]);

  useEffect(() => {
    if (!pending || busy) return;
    const k = pending;
    setPending(null);
    go(k);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending]);
  /* eslint-enable react-hooks/set-state-in-effect */

  function reveal(y: number) {
    setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, y - 16), animated: true }), 60);
  }

  function reset() {
    setResult(null);
    setCaption(null);
    setCaptionMsg('');
    setMsg('');
  }

  function switchTab(t: Tab) {
    if (busy) return;
    setTab(t);
    reset();
  }

  function done(r: CheckResult) {
    Haptics.notificationAsync(
      r.verdict === 'fake' ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success,
    ).catch(() => {});
  }

  async function pickImage(fromCamera: boolean) {
    setMsg('');
    if (fromCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return setMsg('Camera access is off. You can turn it on in Settings.');
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: false, exif: false };
    const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    setImage({ uri: a.uri, mimeType: a.mimeType, fileSize: a.fileSize, width: a.width, height: a.height });
    reset();
  }

  async function pickVideo(fromCamera: boolean) {
    setMsg('');
    if (fromCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return setMsg('Camera access is off. You can turn it on in Settings.');
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['videos'], allowsEditing: false, videoMaxDuration: 60 };
    const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    const v: PickedVideo = { uri: a.uri, mimeType: a.mimeType, fileSize: a.fileSize, duration: a.duration, fileName: a.fileName };
    reset();
    setVideo(v);
    const problem = videoProblem(v);
    if (problem) setMsg(problem);
  }

  async function pasteLink() {
    const t = (await Clipboard.getStringAsync()).trim();
    if (t) setUrl(t);
  }

  async function checkCaption(text: string, deep: boolean) {
    setCaptionMsg('');
    setBusy(deep ? 'caption-deep' : 'caption');
    try {
      const r = deep
        ? await runCheck('deep', { text: text.slice(0, 1000) })
        : await runCheck('news', { text: text.slice(0, 1000), lang: lang() });
      setCaption({ r, kind: deep ? 'deep' : 'news' });
    } catch (e) {
      setCaptionMsg(e instanceof ApiError ? e.message : 'Could not check the caption.');
    } finally {
      setBusy(null);
    }
  }

  async function go(kind: CheckKind) {
    Keyboard.dismiss();
    reset();
    let captionToCheck = '';
    try {
      if (kind === 'photo') {
        if (!image) return;
        setBusy('photo');
        const { dataUrl } = await prepareImage(image);
        const r = await runCheck('photo', { image: dataUrl });
        setResult({ r, kind });
        done(r);
      } else if (kind === 'video') {
        if (!video) return;
        const problem = videoProblem(video);
        if (problem) return setMsg(problem);
        setBusy('upload');
        const r = await checkVideo(video, (st) => setBusy(st === 'upload' ? 'upload' : 'video'));
        setResult({ r, kind });
        done(r);
      } else if (kind === 'link') {
        if (!/https?:\/\//i.test(url)) return setMsg('Paste a link from TikTok, Instagram, Facebook, X or YouTube.');
        setBusy('link');
        const r = await runCheck('link', { url: url.trim() });
        setResult({ r, kind });
        done(r);
        const cap = r.post?.caption?.trim() || '';
        if (cap.length >= 20) captionToCheck = cap;
      } else {
        const t = claim.trim();
        if (t.length < 8) return setMsg('Please paste a longer claim.');
        setBusy('news');
        const first = await runCheck('news', { text: t.slice(0, 1000), lang: lang() });
        if (first.verdict !== 'unclear') {
          setResult({ r: first, kind: 'news' });
          done(first);
        } else {
          // No published fact-check: go straight to the AI analysis with web sources.
          setBusy('deep');
          try {
            const r = await runCheck('deep', { text: t.slice(0, 1000) });
            setResult({ r, kind: 'deep' });
            done(r);
          } catch (e) {
            setResult({ r: first, kind: 'news' });
            throw e;
          }
        }
      }
    } catch (e) {
      const fallback =
        kind === 'photo' ? 'Could not read that photo.' : kind === 'video' ? 'Could not check that video.' : 'Something went wrong. Please try again.';
      setMsg(e instanceof ApiError ? e.message : fallback);
    } finally {
      setBusy(null);
    }
    if (captionToCheck) await checkCaption(captionToCheck, false);
  }

  const busyText: Partial<Record<Exclude<Busy, null>, string>> = {
    upload: 'Uploading the video…',
    video: 'Checking the frames for AI generation. This can take up to a minute…',
    link: 'Reading the post…',
    deep: 'No fact-check found yet. Searching the web and weighing the evidence. This can take up to a minute…',
    caption: 'Checking what the post says…',
    'caption-deep': 'Analyzing the caption with web sources. This can take up to a minute…',
  };

  const captionText = result?.kind === 'link' ? result.r.post?.caption?.trim() || '' : '';

  return (
    <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scrollRef} contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
          <View style={s.header}>
            <AnimatedWordmark fontSize={26} />
            <Link href="/about" asChild>
              <Pressable hitSlop={12} accessibilityLabel="About Fake or True">
                <Text style={s.info}>About</Text>
              </Pressable>
            </Link>
          </View>

          <Text style={s.h1}>Check before you share.</Text>
          <Text style={s.lead}>Find out if a photo or video was made with AI, or if a post or news claim is true.</Text>

          <View style={s.tabs} accessibilityRole="tablist">
            {TABS.map((t) => (
              <Pressable
                key={t.id}
                style={[s.tab, tab === t.id && s.tabOn]}
                onPress={() => switchTab(t.id)}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === t.id }}
              >
                <Text style={[s.tabText, tab === t.id && s.tabTextOn]}>{t.label}</Text>
              </Pressable>
            ))}
          </View>

          {tab === 'photo' ? (
            <View style={s.panel}>
              {image ? (
                <Image source={{ uri: image.uri }} style={s.preview} resizeMode="contain" accessibilityLabel="Selected photo" />
              ) : (
                <View style={s.empty}>
                  <Text style={s.emptyText}>Choose a photo from your gallery or take one.</Text>
                </View>
              )}
              <View style={s.row}>
                <Btn label="Gallery" onPress={() => pickImage(false)} disabled={!!busy} />
                {Platform.OS !== 'web' ? <Btn label="Camera" onPress={() => pickImage(true)} disabled={!!busy} /> : null}
              </View>
              <Primary label="Check photo" busy={busy === 'photo'} disabled={!image || !!busy} onPress={() => go('photo')} />
            </View>
          ) : null}

          {tab === 'video' ? (
            <View style={s.panel}>
              {video ? (
                <View style={s.videoCard}>
                  <Text style={s.videoIcon}>▶</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={s.videoName} numberOfLines={1}>
                      {video.fileName || 'Selected video'}
                    </Text>
                    <Text style={s.videoMeta}>
                      {[fmtDuration(video.duration), video.fileSize ? (video.fileSize / 1048576).toFixed(1) + ' MB' : '']
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  </View>
                </View>
              ) : (
                <View style={s.empty}>
                  <Text style={s.emptyText}>
                    Choose a video up to 1 minute. From TikTok, Instagram or Facebook, save the video first, then pick it here.
                  </Text>
                </View>
              )}
              <View style={s.row}>
                <Btn label="Gallery" onPress={() => pickVideo(false)} disabled={!!busy} />
                {Platform.OS === 'android' ? <Btn label="Record" onPress={() => pickVideo(true)} disabled={!!busy} /> : null}
              </View>
              <Primary
                label="Check video"
                busy={busy === 'upload' || busy === 'video'}
                disabled={!video || !!busy}
                onPress={() => go('video')}
              />
            </View>
          ) : null}

          {tab === 'link' ? (
            <View style={s.panel}>
              <TextInput
                style={[s.input, { minHeight: 56 }]}
                value={url}
                onChangeText={setUrl}
                placeholder="Paste a TikTok, Instagram, Facebook, X or YouTube link"
                placeholderTextColor={C.muted}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
              />
              <View style={s.row}>
                <Btn label="Paste" onPress={pasteLink} disabled={!!busy} />
              </View>
              <Primary label="Check post" busy={busy === 'link'} disabled={!url.trim() || !!busy} onPress={() => go('link')} />
            </View>
          ) : null}

          {tab === 'news' ? (
            <View style={s.panel}>
              <TextInput
                style={s.input}
                value={claim}
                onChangeText={setClaim}
                placeholder="Paste a headline, claim or short news text…"
                placeholderTextColor={C.muted}
                multiline
                maxLength={1000}
                textAlignVertical="top"
              />
              <Primary label="Check claim" busy={busy === 'news' || busy === 'deep'} disabled={!!busy} onPress={() => go('news')} />
            </View>
          ) : null}

          {busy && busyText[busy] ? <Text style={s.wait}>{busyText[busy]}</Text> : null}

          {msg ? (
            <Text style={s.msg} onLayout={(e) => reveal(e.nativeEvent.layout.y)}>
              {msg}
            </Text>
          ) : null}

          {result ? (
            <View onLayout={(e) => reveal(e.nativeEvent.layout.y)}>
              {result.r.post ? (
                <View style={s.post}>
                  {result.r.post.thumbnail ? (
                    <Image source={{ uri: result.r.post.thumbnail }} style={s.postImg} resizeMode="cover" />
                  ) : null}
                  <View style={{ flex: 1 }}>
                    <Text style={s.postWho} numberOfLines={1}>
                      {result.r.post.platform}
                      {result.r.post.author ? ' · ' + result.r.post.author : ''}
                    </Text>
                    {captionText ? (
                      <Text style={s.postCap} numberOfLines={4}>
                        {captionText}
                      </Text>
                    ) : null}
                  </View>
                </View>
              ) : null}
              {result.kind === 'link' ? <Text style={s.section}>{result.r.post?.images?.length ? 'Photos' : 'Cover image'}</Text> : null}
              <ResultView
                result={result.r}
                kind={result.kind}
                photoUri={result.kind === 'photo' ? image?.uri : result.kind === 'link' ? result.r.post?.thumbnail || null : null}
              />
            </View>
          ) : null}

          {result?.kind === 'link' && captionText.length >= 20 ? (
            <View>
              <Text style={[s.section, { marginTop: 22 }]}>What the post says</Text>
              {caption ? <ResultView result={caption.r} kind={caption.kind} /> : null}
              {captionMsg ? <Text style={s.msg}>{captionMsg}</Text> : null}
              {caption?.kind !== 'deep' ? (
                <View style={{ marginTop: 14 }}>
                  <Btn
                    label="Analyze the caption in depth (AI)"
                    onPress={() => checkCaption(captionText, true)}
                    disabled={!!busy}
                    busy={busy === 'caption-deep'}
                  />
                </View>
              ) : null}
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Btn({ label, onPress, disabled, busy }: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <Pressable style={[s.btn, s.alt, disabled && s.disabled]} onPress={onPress} disabled={disabled} accessibilityRole="button">
      {busy ? <ActivityIndicator color={C.text} /> : <Text style={s.btnText}>{label}</Text>}
    </Pressable>
  );
}

function Primary({ label, onPress, disabled, busy }: { label: string; onPress: () => void; disabled?: boolean; busy?: boolean }) {
  return (
    <Pressable style={[s.btn, s.primary, disabled && s.disabled]} onPress={onPress} disabled={disabled} accessibilityRole="button">
      {busy ? <ActivityIndicator color="#fff" /> : <Text style={[s.btnText, s.white]}>{label}</Text>}
    </Pressable>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  scroll: { padding: 20, paddingBottom: 48, maxWidth: 640, width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 22 },
  info: { color: C.muted, fontSize: 15, fontWeight: '500' },
  h1: { color: C.text, fontSize: 28, fontWeight: '800', letterSpacing: -0.5 },
  lead: { color: C.muted, fontSize: 15.5, lineHeight: 22, marginTop: 6, marginBottom: 18 },
  tabs: { flexDirection: 'row', backgroundColor: C.soft, borderRadius: 12, padding: 4, marginBottom: 14 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 9, alignItems: 'center' },
  tabOn: {
    backgroundColor: C.panel,
    shadowColor: '#3C2814',
    shadowOpacity: 0.08,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
  },
  tabText: { color: C.muted, fontSize: 14.5, fontWeight: '600' },
  tabTextOn: { color: C.text },
  panel: { backgroundColor: C.panel, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 16, gap: 12 },
  empty: {
    minHeight: 150,
    borderRadius: 12,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  emptyText: { color: C.muted, fontSize: 14.5, lineHeight: 21, textAlign: 'center' },
  preview: { height: 240, borderRadius: 12, backgroundColor: C.soft },
  videoCard: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 12, backgroundColor: C.soft, padding: 16 },
  videoIcon: { fontSize: 26, color: C.fake },
  videoName: { color: C.text, fontSize: 15, fontWeight: '600' },
  videoMeta: { color: C.muted, fontSize: 13.5, marginTop: 2 },
  row: { flexDirection: 'row', gap: 10 },
  btn: { minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  primary: { backgroundColor: C.fake },
  alt: { flexGrow: 1, backgroundColor: C.panel, borderWidth: 1, borderColor: C.line },
  disabled: { opacity: 0.45 },
  btnText: { fontSize: 16, fontWeight: '600', color: C.text, textAlign: 'center' },
  white: { color: '#fff' },
  input: {
    minHeight: 140,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: C.line,
    padding: 14,
    fontSize: 16,
    color: C.text,
    backgroundColor: C.bg,
  },
  wait: { color: C.muted, fontSize: 13.5, lineHeight: 19, marginTop: 12 },
  msg: { color: C.fake, fontSize: 14.5, lineHeight: 20, marginTop: 12 },
  section: { color: C.muted, fontSize: 13, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 18, marginBottom: -8 },
  post: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 18,
    backgroundColor: C.panel,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.line,
    padding: 12,
  },
  postImg: { width: 72, height: 96, borderRadius: 8, backgroundColor: C.soft },
  postWho: { color: C.text, fontSize: 14, fontWeight: '700' },
  postCap: { color: C.text, fontSize: 14, lineHeight: 20, marginTop: 4 },
});

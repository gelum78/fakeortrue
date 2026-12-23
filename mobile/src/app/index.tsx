import { useRef, useState, type ComponentRef } from 'react';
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
import * as Haptics from 'expo-haptics';
import { Wordmark } from '../components/Logo';
import { ResultView } from '../components/ResultView';
import { ApiError, runCheck, type CheckKind, type CheckResult } from '../lib/api';
import { prepareImage, type PickedImage } from '../lib/image';
import { C } from '../theme';

type Tab = 'photo' | 'news';

export default function CheckScreen() {
  const [tab, setTab] = useState<Tab>('photo');
  const [image, setImage] = useState<PickedImage | null>(null);
  const [claim, setClaim] = useState('');
  const [busy, setBusy] = useState<CheckKind | null>(null);
  const [msg, setMsg] = useState('');
  const [result, setResult] = useState<{ r: CheckResult; kind: CheckKind } | null>(null);
  const [showDeep, setShowDeep] = useState(false);
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const resultY = useRef(0);

  function reveal(y: number) {
    resultY.current = y;
    setTimeout(() => scrollRef.current?.scrollTo({ y: Math.max(0, y - 16), animated: true }), 60);
  }

  function switchTab(t: Tab) {
    setTab(t);
    setResult(null);
    setMsg('');
  }

  async function pick(fromCamera: boolean) {
    setMsg('');
    if (fromCamera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) {
        setMsg('Camera access is off. You can turn it on in Settings.');
        return;
      }
    }
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, allowsEditing: false, exif: false };
    const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    setImage({ uri: a.uri, mimeType: a.mimeType, fileSize: a.fileSize, width: a.width, height: a.height });
    setResult(null);
  }

  async function go(kind: CheckKind) {
    Keyboard.dismiss();
    setMsg('');
    setResult(null);
    setBusy(kind);
    try {
      let r: CheckResult;
      if (kind === 'photo') {
        if (!image) return;
        const { dataUrl } = await prepareImage(image);
        r = await runCheck('photo', { image: dataUrl });
      } else {
        const t = claim.trim();
        if (t.length < 8) {
          setMsg('Please paste a longer claim.');
          return;
        }
        if (kind === 'news') setShowDeep(true);
        r = kind === 'news'
          ? await runCheck('news', { text: t.slice(0, 1000), lang: (Intl.DateTimeFormat().resolvedOptions().locale || 'en').slice(0, 2) })
          : await runCheck('deep', { text: t.slice(0, 1000) });
      }
      setResult({ r, kind });
      Haptics.notificationAsync(
        r.verdict === 'fake' ? Haptics.NotificationFeedbackType.Warning : Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : kind === 'photo' ? 'Could not read that photo.' : 'Something went wrong. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <SafeAreaView style={s.safe} edges={['top', 'left', 'right']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scrollRef} contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
          <View style={s.header}>
            <Wordmark />
            <Link href="/about" asChild>
              <Pressable hitSlop={12} accessibilityLabel="About Fake or True">
                <Text style={s.info}>About</Text>
              </Pressable>
            </Link>
          </View>

          <Text style={s.h1}>Check before you share.</Text>
          <Text style={s.lead}>Find out if a photo was made with AI, or if a news claim has been fact-checked.</Text>

          <View style={s.tabs} accessibilityRole="tablist">
            {(['photo', 'news'] as Tab[]).map((t) => (
              <Pressable
                key={t}
                style={[s.tab, tab === t && s.tabOn]}
                onPress={() => switchTab(t)}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === t }}
              >
                <Text style={[s.tabText, tab === t && s.tabTextOn]}>{t === 'photo' ? 'Photo' : 'News'}</Text>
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
                <Pressable style={[s.btn, s.alt]} onPress={() => pick(false)} accessibilityRole="button">
                  <Text style={s.btnText}>Gallery</Text>
                </Pressable>
                {Platform.OS !== 'web' ? (
                  <Pressable style={[s.btn, s.alt]} onPress={() => pick(true)} accessibilityRole="button">
                    <Text style={s.btnText}>Camera</Text>
                  </Pressable>
                ) : null}
              </View>
              <Pressable
                style={[s.btn, s.primary, (!image || !!busy) && s.disabled]}
                disabled={!image || !!busy}
                onPress={() => go('photo')}
                accessibilityRole="button"
              >
                {busy === 'photo' ? <ActivityIndicator color="#fff" /> : <Text style={[s.btnText, s.white]}>Check photo</Text>}
              </Pressable>
            </View>
          ) : (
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
              <Pressable
                style={[s.btn, s.primary, !!busy && s.disabled]}
                disabled={!!busy}
                onPress={() => go('news')}
                accessibilityRole="button"
              >
                {busy === 'news' ? <ActivityIndicator color="#fff" /> : <Text style={[s.btnText, s.white]}>Check fact-checks</Text>}
              </Pressable>
              {showDeep ? (
                <Pressable
                  style={[s.btn, s.alt, !!busy && s.disabled]}
                  disabled={!!busy}
                  onPress={() => go('deep')}
                  accessibilityRole="button"
                >
                  {busy === 'deep' ? <ActivityIndicator color={C.text} /> : <Text style={s.btnText}>Analyze in depth (AI)</Text>}
                </Pressable>
              ) : null}
              {busy === 'deep' ? (
                <Text style={s.wait}>Searching the web and weighing the evidence. This can take up to a minute…</Text>
              ) : null}
            </View>
          )}

          {msg ? (
            <Text style={s.msg} onLayout={(e) => reveal(e.nativeEvent.layout.y)}>
              {msg}
            </Text>
          ) : null}
          {result ? (
            <View onLayout={(e) => reveal(e.nativeEvent.layout.y)}>
              <ResultView result={result.r} kind={result.kind} photoUri={result.kind === 'photo' ? image?.uri : null} />
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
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
  tabOn: { backgroundColor: C.panel, shadowColor: '#3C2814', shadowOpacity: 0.08, shadowRadius: 6, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  tabText: { color: C.muted, fontSize: 15, fontWeight: '600' },
  tabTextOn: { color: C.text },
  panel: { backgroundColor: C.panel, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 16, gap: 12 },
  empty: { height: 180, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.line, alignItems: 'center', justifyContent: 'center', padding: 20 },
  emptyText: { color: C.muted, fontSize: 14.5, textAlign: 'center' },
  preview: { height: 240, borderRadius: 12, backgroundColor: C.soft },
  row: { flexDirection: 'row', gap: 10 },
  btn: { flex: 0, minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  primary: { backgroundColor: C.fake },
  alt: { flexGrow: 1, backgroundColor: C.panel, borderWidth: 1, borderColor: C.line },
  disabled: { opacity: 0.45 },
  btnText: { fontSize: 16, fontWeight: '600', color: C.text },
  white: { color: '#fff' },
  input: { minHeight: 140, borderRadius: 12, borderWidth: 1, borderColor: C.line, padding: 14, fontSize: 16, color: C.text, backgroundColor: C.bg },
  wait: { color: C.muted, fontSize: 13.5, lineHeight: 19 },
  msg: { color: C.fake, fontSize: 14.5, marginTop: 12 },
});

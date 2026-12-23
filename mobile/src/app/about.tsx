import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import Constants from 'expo-constants';
import { AnimatedMark } from '../components/AnimatedLogo';
import { C, SITE } from '../theme';

export default function About() {
  return (
    <ScrollView contentContainerStyle={s.wrap}>
      <AnimatedMark size={72} />
      <Text style={s.h}>How it works</Text>
      <Text style={s.p}>
        Photos are checked by an AI-image detector and for Content Credentials (C2PA), a signed record of where a picture came from.
        “True” means no signs of AI were found. It does not prove a photo is genuine or unedited.
      </Text>
      <Text style={s.p}>
        News claims are first matched against published fact-checks. If none exist, you can run an AI analysis that searches the
        web and cites its sources. It can make mistakes, so read the sources before you decide.
      </Text>
      <Text style={s.h}>Your data</Text>
      <Text style={s.p}>
        Photos and text are sent to our servers and our detection providers only to run the check. We do not keep them. The share image is made on your phone.
      </Text>
      <Pressable onPress={() => WebBrowser.openBrowserAsync(SITE + '/privacy')} accessibilityRole="link">
        <Text style={s.link}>Privacy notice</Text>
      </Pressable>
      <Pressable onPress={() => WebBrowser.openBrowserAsync(SITE)} accessibilityRole="link">
        <Text style={s.link}>fakeortrue.app</Text>
      </Pressable>
      <Text style={s.small}>
        Fake or True {Constants.expoConfig?.version ?? ''} · MEF AUTOMATION SRL · contact@fakeortrue.app
      </Text>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  wrap: { padding: 24, paddingBottom: 48, maxWidth: 640, width: '100%', alignSelf: 'center' },
  h: { color: C.text, fontSize: 19, fontWeight: '700', marginTop: 22, marginBottom: 6 },
  p: { color: C.text, fontSize: 15, lineHeight: 22, marginBottom: 10 },
  link: { color: C.true, fontSize: 15, marginTop: 8, textDecorationLine: 'underline' },
  small: { color: C.muted, fontSize: 12.5, marginTop: 28 },
});

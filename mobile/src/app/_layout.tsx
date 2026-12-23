import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import { ShareIntentProvider } from 'expo-share-intent';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { C } from '../theme';

export default function RootLayout() {
  return (
    <ShareIntentProvider options={{ disabled: Platform.OS === 'web', resetOnBackground: false }}>
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: C.bg },
          headerTintColor: C.text,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: C.bg },
        }}
      >
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="about" options={{ title: 'About', presentation: 'modal' }} />
      </Stack>
    </SafeAreaProvider>
    </ShareIntentProvider>
  );
}

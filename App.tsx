import React from 'react';
import { View, StyleSheet } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppStoreProvider } from './src/state/store';
import { RootNavigator } from './src/navigation/Nav';
import { C } from './src/theme/tokens';

export default function App() {
  return (
    <SafeAreaProvider>
      <AppStoreProvider>
        <View style={styles.root}>
          <StatusBar style="light" />
          <RootNavigator />
        </View>
      </AppStoreProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: C.bg,
  },
});

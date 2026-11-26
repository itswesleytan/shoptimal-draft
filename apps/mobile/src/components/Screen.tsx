import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { spacing } from '@/theme/tokens';
import { usePalette } from '@/theme/useTheme';

/** Every screen: safe area, scrolls when system text is very large, actions pinned to the bottom. */
export function Screen({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  const palette = usePalette();
  return (
    <SafeAreaView style={[styles.root, { backgroundColor: palette.background }]}>
      <ScrollView contentContainerStyle={styles.content}>{children}</ScrollView>
      {actions ? <View style={styles.actions}>{actions}</View> : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: spacing.lg, gap: spacing.md },
  actions: { padding: spacing.lg, gap: spacing.md },
});

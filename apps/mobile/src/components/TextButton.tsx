import { Pressable, StyleSheet, Text } from 'react-native';

import { fontSize, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/useTheme';

/**
 * A low-emphasis action such as "Undo" or "Go back". Not a primary button (R8), but
 * still a full 48pt touch target with a screen-reader label (R10).
 */
export function TextButton({
  label,
  onPress,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  const p = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [styles.base, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Text style={[styles.label, { color: p.onSecondary }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: touchTarget.minSize,
    minWidth: touchTarget.minSize,
    justifyContent: 'center',
    alignSelf: 'flex-start',
  },
  label: { fontSize: fontSize.body, fontWeight: '600', textDecorationLine: 'underline' },
});

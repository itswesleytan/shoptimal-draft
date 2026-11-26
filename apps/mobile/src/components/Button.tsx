import { Pressable, StyleSheet, Text } from 'react-native';

import { fontSize, spacing, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/useTheme';

interface Props {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary';
  /** Read by VoiceOver/TalkBack after the label, e.g. "Marks bananas as found". */
  hint?: string;
  disabled?: boolean;
}

/** In-store screens show at most two of these (R8). */
export function Button({ label, onPress, variant = 'primary', hint, disabled }: Props) {
  const palette = usePalette();
  const bg = variant === 'primary' ? palette.primary : palette.secondary;
  const fg = variant === 'primary' ? palette.onPrimary : palette.onSecondary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        { backgroundColor: bg, opacity: disabled ? 0.5 : pressed ? 0.85 : 1 },
      ]}
    >
      <Text style={[styles.label, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: touchTarget.primaryMinHeight,
    borderRadius: 16,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: fontSize.label, fontWeight: '700', textAlign: 'center' },
});

import { StyleSheet, View } from 'react-native';

import { usePalette } from '@/theme/useTheme';

/** Progress through the trip, shown across the top of every stop screen (core flow step 4). */
export function ProgressBar({ answered, total }: { answered: number; total: number }) {
  const p = usePalette();
  const pct = total === 0 ? 0 : Math.round((answered / total) * 100);
  return (
    <View
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`${answered} of ${total} items done`}
      accessibilityValue={{ min: 0, max: total, now: answered }}
      style={[styles.track, { backgroundColor: p.secondary }]}
    >
      <View style={[styles.fill, { width: `${pct}%`, backgroundColor: p.primary }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 12, borderRadius: 6, overflow: 'hidden' },
  fill: { height: '100%' },
});

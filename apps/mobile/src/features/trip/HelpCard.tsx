import { StyleSheet, View } from 'react-native';

import type { ResolvedItem } from '@shoptimal/core';

import { Text } from '@/components/Text';
import { spacing } from '@/theme/tokens';
import { usePalette } from '@/theme/useTheme';

/**
 * F8 help card: the shopper turns the phone around and a store worker reads it.
 * Written to the worker, in plain words, with every name the item goes by.
 * The aisle is shown only when the app has one, labelled as what the app expected.
 */
export function HelpCard({ item }: { item: ResolvedItem }) {
  const p = usePalette();
  const aisle = item.placement.kind === 'located' ? item.placement.aisleLabel : null;
  return (
    <View
      accessible
      accessibilityLabel={[
        'Help card for a store worker.',
        `Could you help me find ${item.displayName}?`,
        item.altNames.length > 0 ? `It may also be called ${item.altNames.join(', ')}.` : '',
        aisle ? `My app expected it in ${aisle}.` : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={[styles.card, { borderColor: p.text, backgroundColor: p.background }]}
    >
      <Text variant="body">Hello! Could you help me find:</Text>
      <Text variant="hero">{item.displayName}</Text>
      {item.altNames.length > 0 ? (
        <Text variant="title">Also called: {item.altNames.join(', ')}</Text>
      ) : null}
      {aisle ? <Text variant="muted">My app expected it in {aisle}.</Text> : null}
      <Text variant="muted">Thank you.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 3, borderRadius: 16, padding: spacing.lg, gap: spacing.md },
});

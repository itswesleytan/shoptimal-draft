import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';

import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { Text } from '@/components/Text';
import { fontSize, spacing, touchTarget } from '@/theme/tokens';
import { usePalette } from '@/theme/useTheme';

/**
 * F2 list entry, minimal: one item per line, sent to plan-trip.
 * TODO(F2): save the list to the phone and the account; live matching via match-items.
 */
export default function ListEntry() {
  const { store } = useLocalSearchParams<{ store: string }>();
  const [text, setText] = useState('');
  const palette = usePalette();
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l !== '');

  return (
    <Screen
      actions={
        <Button
          label="Plan my trip"
          disabled={lines.length === 0}
          onPress={() =>
            router.push({ pathname: '/plan', params: { store, items: JSON.stringify(lines) } })
          }
        />
      }
    >
      <Text variant="title">Your list</Text>
      <Text variant="muted">Type one item on each line.</Text>
      <TextInput
        accessibilityLabel="Shopping list, one item per line"
        multiline
        autoCapitalize="none"
        value={text}
        onChangeText={setText}
        style={[
          styles.input,
          { color: palette.text, borderColor: palette.border, backgroundColor: palette.background },
        ]}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  input: {
    minHeight: touchTarget.primaryMinHeight * 3,
    borderWidth: 2,
    borderRadius: 12,
    padding: spacing.md,
    fontSize: fontSize.body,
    textAlignVertical: 'top',
  },
});

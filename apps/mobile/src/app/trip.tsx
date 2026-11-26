import { Redirect } from 'expo-router';
import { useState } from 'react';

import { canUndo, currentStep, tripProgress, type CantFindChoice } from '@shoptimal/core';

import { Button } from '@/components/Button';
import { ProgressBar } from '@/components/ProgressBar';
import { Screen } from '@/components/Screen';
import { Text } from '@/components/Text';
import { TextButton } from '@/components/TextButton';
import { HelpCard } from '@/features/trip/HelpCard';
import { useTrip } from '@/features/trip/TripProvider';

/**
 * F7 guided stop screen: one item, one decision, two primary buttons (R8).
 * "Can't find it" swaps in its own three choices (F8); each choice advances the trip.
 */
export default function TripScreen() {
  const { trip, dispatch, saveFailed } = useTrip();
  /**
   * The "Can't find it" panel and which item it is open for. Keyed by item so it can
   * never carry over to the next item, and the old stop never flashes back while a
   * choice is saving.
   */
  const [panel, setPanel] = useState<{ itemId: string; view: 'choices' | 'card' } | null>(null);

  if (trip === undefined) return null;
  if (!trip) return <Redirect href="/" />;
  if (trip.status === 'finished') return <Redirect href="/done" />;

  const step = currentStep(trip);
  if (!step) return <Redirect href="/done" />;
  const progress = tripProgress(trip);
  const { item, stop } = step;
  const placement = item.placement.kind === 'located' ? item.placement : null;
  const saveWarning = saveFailed ? (
    <Text variant="warning" accessibilityRole="alert">
      That tap was not saved. Please tap again.
    </Text>
  ) : null;

  const view = panel?.itemId === item.listItemId ? panel.view : null;
  const openPanel = (v: 'choices' | 'card') => setPanel({ itemId: item.listItemId, view: v });
  // Every choice advances the trip; help_card and report_empty also file a report for review (F8, F14).
  const choose = (choice: CantFindChoice) => dispatch({ type: 'CANT_FIND', choice });

  if (view === 'card') {
    return (
      <Screen
        actions={
          <Button
            label="Next item"
            hint="Moves on to the next item on your list"
            onPress={() => choose('help_card')}
          />
        }
      >
        <HelpCard item={item} />
        {saveWarning}
        <TextButton label="Go back" onPress={() => openPanel('choices')} />
      </Screen>
    );
  }

  if (view === 'choices') {
    return (
      <Screen
        actions={
          <>
            <Button label="Show a card to a worker" onPress={() => openPanel('card')} />
            <Button
              label="The shelf is empty"
              variant="secondary"
              onPress={() => choose('report_empty')}
            />
            <Button label="Skip for now" variant="secondary" onPress={() => choose('skip')} />
          </>
        }
      >
        <Text variant="title">{`Can't find ${item.displayName}?`}</Text>
        {saveWarning}
        <TextButton label="Go back" onPress={() => setPanel(null)} />
      </Screen>
    );
  }

  return (
    <Screen
      actions={
        <>
          <Button
            label="Got it"
            hint={`Marks ${item.displayName} as found`}
            onPress={() => dispatch({ type: 'GOT_IT' })}
          />
          <Button label="Can't find it" variant="secondary" onPress={() => openPanel('choices')} />
        </>
      }
    >
      <ProgressBar answered={progress.answered} total={progress.total} />
      <Text variant="muted">
        Stop {progress.stopNumber} of {progress.stopCount}
      </Text>
      <Text variant="hero">{stop.aisleLabel}</Text>
      {placement?.section ? <Text variant="title">{placement.section}</Text> : null}
      <Text variant="title">{item.displayName}</Text>
      {item.altNames.length > 0 ? (
        <Text variant="muted">Also called: {item.altNames.join(', ')}</Text>
      ) : null}
      {item.hint ? <Text>{item.hint}</Text> : null}
      {placement?.flagged ? <Text variant="warning">This item may have moved.</Text> : null}
      {saveWarning}
      {canUndo(trip) ? (
        <TextButton
          label="Undo"
          accessibilityLabel="Undo last tap"
          onPress={() => dispatch({ type: 'UNDO' })}
        />
      ) : null}
    </Screen>
  );
}

import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import type { TripPlan } from '@shoptimal/core';
import { samplePlan } from '@shoptimal/core/testing';

import { PlanReview } from '../PlanReview';
import type { PlanTripResult } from '../planTripClient';

const ok = (plan: TripPlan = samplePlan()): PlanTripResult => ({
  kind: 'ok',
  tripId: 'trip-1',
  plan,
});

function setup(
  requestPlan: () => Promise<PlanTripResult>,
  onStart = jest.fn(async (_id: string, _plan: TripPlan) => true),
) {
  const onBack = jest.fn();
  return render(<PlanReview requestPlan={requestPlan} onStart={onStart} onBack={onBack} />).then(
    () => ({ onStart, onBack }),
  );
}

describe('PlanReview (F5, F4)', () => {
  it('shows the stops in walking order and the unknown items', async () => {
    await setup(async () => ok());
    expect(await screen.findByText('Your trip')).toBeTruthy();
    expect(screen.getByText('3 stops · about 12 minutes')).toBeTruthy();
    expect(screen.getByText('Aisle 1: Bananas, Apples')).toBeTruthy();
    expect(screen.getByText('Location unknown: Za’atar')).toBeTruthy();
  });

  it('starts the trip with the server’s trip id', async () => {
    const { onStart } = await setup(async () => ok());
    await fireEvent.press(await screen.findByRole('button', { name: 'Start shopping' }));
    await act(async () => {});
    expect(onStart).toHaveBeenCalledWith('trip-1', samplePlan());
  });

  it('ignores a second tap on "Start shopping" while the trip is saving (F10)', async () => {
    let finish!: (v: boolean) => void;
    const onStart = jest.fn(
      (_id: string, _plan: TripPlan) => new Promise<boolean>((r) => (finish = r)),
    );
    await setup(async () => ok(), onStart);
    const start = await screen.findByRole('button', { name: 'Start shopping' });
    await fireEvent.press(start);
    await fireEvent.press(start);
    await act(async () => finish(true));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('lets the shopper try again after a failed save', async () => {
    const onStart = jest
      .fn(async (_id: string, _plan: TripPlan) => true)
      .mockResolvedValueOnce(false);
    await setup(async () => ok(), onStart);
    const start = await screen.findByRole('button', { name: 'Start shopping' });
    await fireEvent.press(start);
    await fireEvent.press(start);
    expect(onStart).toHaveBeenCalledTimes(2);
  });

  it('shows the error and retries on "Try again"', async () => {
    const requestPlan = jest
      .fn(async (): Promise<PlanTripResult> => ok())
      .mockResolvedValueOnce({ kind: 'error', reason: 'offline', message: 'No internet.' });
    await setup(requestPlan);
    expect(await screen.findByText('No internet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start shopping' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Your trip')).toBeTruthy();
    expect(requestPlan).toHaveBeenCalledTimes(2);
  });

  it('offers no "Start shopping" when nothing on the list could be placed', async () => {
    await setup(async () => ok({ ...samplePlan(), stops: [] }));
    expect(
      await screen.findByText('None of these items could be placed in this store.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start shopping' })).toBeNull();
    expect(screen.getByText('Location unknown: Za’atar')).toBeTruthy();
  });

  it('goes back from the error screen', async () => {
    const { onBack } = await setup(async () => ({
      kind: 'error',
      reason: 'signed_out',
      message: 'Please sign in to plan a trip.',
    }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Go back' }));
    expect(onBack).toHaveBeenCalled();
  });
});

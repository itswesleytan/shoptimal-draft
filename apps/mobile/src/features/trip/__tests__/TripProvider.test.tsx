import { describe, expect, it, jest } from '@jest/globals';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { ReactNode } from 'react';

import { restoreTrip, serializeTrip, startTrip } from '@shoptimal/core';
import { samplePlan } from '@shoptimal/core/testing';

import { TripProvider, useTrip } from '../TripProvider';
import { memoryTripStorage, type TripStorage } from '../tripStorage';

jest.mock('expo-sqlite/kv-store', () => ({ Storage: {} }));

/** RNTL v14: renderHook is async. */
function setup(storage: TripStorage) {
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TripProvider storage={storage} now={() => '2027-01-01T00:00:00.000Z'}>
      {children}
    </TripProvider>
  );
  return renderHook(() => useTrip(), { wrapper });
}

describe('TripProvider (F10, R4)', () => {
  it('resumes a saved trip at the same item', async () => {
    const saved = startTrip('t1', samplePlan());
    const storage = memoryTripStorage(
      serializeTrip({ ...saved, cursor: { stopIndex: 1, itemIndex: 0 } }),
    );
    const { result } = await setup(storage);
    await waitFor(() => expect(result.current.trip).not.toBeUndefined());
    expect(result.current.trip?.cursor).toEqual({ stopIndex: 1, itemIndex: 0 });
  });

  it('treats a corrupt save as no trip instead of crashing', async () => {
    const { result } = await setup(memoryTripStorage('{not json'));
    await waitFor(() => expect(result.current.trip).toBeNull());
  });

  it('saves each tap before exposing the new state', async () => {
    const storage = memoryTripStorage();
    const { result } = await setup(storage);
    await waitFor(() => expect(result.current.trip).toBeNull());
    await act(() => result.current.begin('t1', samplePlan()));
    await act(() => result.current.dispatch({ type: 'GOT_IT' }));
    expect(restoreTrip(storage.value)).toEqual(result.current.trip);
    expect(result.current.trip?.history).toHaveLength(1);
  });

  it('ignores a second tap that arrives while the first is saving', async () => {
    let release!: () => void;
    const base = memoryTripStorage();
    const save = jest.fn<TripStorage['save']>(base.save);
    const storage: TripStorage = { ...base, save };
    const { result } = await setup(storage);
    await waitFor(() => expect(result.current.trip).toBeNull());
    await act(() => result.current.begin('t1', samplePlan()));

    save.mockImplementationOnce(
      (s) => new Promise<void>((r) => (release = () => base.save(s).then(r))),
    );
    await act(async () => {
      const first = result.current.dispatch({ type: 'GOT_IT' });
      const second = result.current.dispatch({ type: 'GOT_IT' });
      release();
      await Promise.all([first, second]);
    });
    expect(result.current.trip?.history).toHaveLength(1);
  });

  it('keeps showing the saved state when a save fails, and recovers on the next tap', async () => {
    const base = memoryTripStorage();
    const save = jest.fn<TripStorage['save']>(base.save);
    const { result } = await setup({ ...base, save });
    await waitFor(() => expect(result.current.trip).toBeNull());
    await act(() => result.current.begin('t1', samplePlan()));

    save.mockRejectedValueOnce(new Error('disk full'));
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.dispatch({ type: 'GOT_IT' });
    });
    expect(ok).toBe(false);
    expect(result.current.saveFailed).toBe(true);
    expect(result.current.trip?.history).toHaveLength(0);
    expect(restoreTrip(base.value)).toEqual(result.current.trip);

    await act(async () => {
      ok = await result.current.dispatch({ type: 'GOT_IT' });
    });
    expect(ok).toBe(true);
    expect(result.current.saveFailed).toBe(false);
    expect(result.current.trip?.history).toHaveLength(1);
  });

  it('starts only one trip when "Start" is tapped twice', async () => {
    const base = memoryTripStorage();
    const save = jest.fn<TripStorage['save']>(base.save);
    const { result } = await setup({ ...base, save });
    await waitFor(() => expect(result.current.trip).toBeNull());
    let results: boolean[] = [];
    await act(async () => {
      results = await Promise.all([
        result.current.begin('t1', samplePlan()),
        result.current.begin('t2', samplePlan()),
      ]);
    });
    expect(results).toEqual([true, false]);
    expect(save).toHaveBeenCalledTimes(1);
    expect(result.current.trip?.tripId).toBe('t1');
  });

  it('ignores a tap when there is no trip', async () => {
    const { result } = await setup(memoryTripStorage());
    await waitFor(() => expect(result.current.trip).toBeNull());
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.dispatch({ type: 'GOT_IT' });
    });
    expect(ok).toBe(false);
  });
});

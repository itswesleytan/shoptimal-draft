import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { Text as RNText } from 'react-native';

import { startTrip } from '@shoptimal/core';
import { samplePlan } from '@shoptimal/core/testing';

import { TripSyncer } from '@/features/sync/TripSyncer';
import { memoryUploadStore } from '@/features/sync/uploadStore';
import { fakeSyncServer } from '@/testing/fakeSyncServer';
import { controllableStorage, renderWithTrip } from '@/testing/renderWithTrip';

import TripScreen from '@/app/trip';

jest.mock('expo-sqlite/kv-store', () => ({ Storage: {} }));
jest.mock('expo-router', () => {
  const { Text } = jest.requireActual<{ Text: typeof RNText }>('react-native');
  return {
    Redirect: ({ href }: { href: string }) => <Text>{`redirect:${href}`}</Text>,
    router: { replace: jest.fn(), push: jest.fn() },
  };
});

const fresh = () => startTrip('t1', samplePlan());

describe('Stop screen (F7, R8)', () => {
  it('shows one item with its aisle and the two primary buttons', async () => {
    await renderWithTrip(<TripScreen />, controllableStorage(fresh()).storage);
    expect(screen.getByText('Aisle 1')).toBeTruthy();
    expect(screen.getByText('Bananas')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Got it' })).toBeTruthy();
    expect(screen.getByRole('button', { name: "Can't find it" })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Undo last tap' })).toBeNull();
  });

  it('"Got it" moves to the next item and offers undo (F9)', async () => {
    await renderWithTrip(<TripScreen />, controllableStorage(fresh()).storage);
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Got it' })));
    expect(screen.getByText('Apples')).toBeTruthy();
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Undo last tap' })));
    expect(screen.getByText('Bananas')).toBeTruthy();
  });
});

describe('"Can\'t find it" (F8)', () => {
  it('lands on the next item, not on its choices, after a choice', async () => {
    await renderWithTrip(<TripScreen />, controllableStorage(fresh()).storage);
    await act(() => fireEvent.press(screen.getByRole('button', { name: "Can't find it" })));
    expect(screen.getByText("Can't find Bananas?")).toBeTruthy();

    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Skip for now' })));
    expect(screen.getByText('Apples')).toBeTruthy();
    expect(screen.queryByText("Can't find Apples?")).toBeNull();
    expect(screen.getByRole('button', { name: 'Got it' })).toBeTruthy();
  });

  it('keeps showing the choices for the same item while the choice is saving', async () => {
    const { storage, base, save } = controllableStorage(fresh());
    await renderWithTrip(<TripScreen />, storage);
    await act(() => fireEvent.press(screen.getByRole('button', { name: "Can't find it" })));

    let release!: () => void;
    save.mockImplementationOnce(
      (s) => new Promise<void>((r) => (release = () => void base.save(s).then(r))),
    );
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Skip for now' }));
    });
    // Saving: the old stop screen must not flash back.
    expect(screen.queryByRole('button', { name: 'Got it' })).toBeNull();
    expect(screen.getByText("Can't find Bananas?")).toBeTruthy();

    await act(async () => release());
    await waitFor(() => expect(screen.getByText('Apples')).toBeTruthy());
  });

  it('help card: shows the item and its other names, and advances only on "Next item"', async () => {
    const { storage, save } = controllableStorage(fresh());
    await renderWithTrip(<TripScreen />, storage);
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Got it' })));
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Got it' })));
    expect(screen.getByText('Chickpeas')).toBeTruthy();
    save.mockClear();

    await act(() => fireEvent.press(screen.getByRole('button', { name: "Can't find it" })));
    await act(() =>
      fireEvent.press(screen.getByRole('button', { name: 'Show a card to a worker' })),
    );
    expect(screen.getByText('Hello! Could you help me find:')).toBeTruthy();
    expect(screen.getByText('My app expected it in Aisle 4.')).toBeTruthy();
    expect(save).not.toHaveBeenCalled(); // opening the card is not an answer

    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Next item' })));
    expect(screen.getByText('Aisle 7')).toBeTruthy();
    expect(screen.getByText('Milk')).toBeTruthy();
    const saved = JSON.parse(String(save.mock.calls.at(-1)?.[0])) as {
      log: { type: string; choice?: string }[];
    };
    expect(saved.log.at(-1)).toMatchObject({ type: 'CANT_FIND', choice: 'help_card' });
  });

  it('help card: "Go back" returns to the choices for the same item', async () => {
    await renderWithTrip(<TripScreen />, controllableStorage(fresh()).storage);
    await act(() => fireEvent.press(screen.getByRole('button', { name: "Can't find it" })));
    await act(() =>
      fireEvent.press(screen.getByRole('button', { name: 'Show a card to a worker' })),
    );
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Go back' })));
    expect(screen.getByText("Can't find Bananas?")).toBeTruthy();
  });

  it('"Go back" returns to the same item without changing the trip', async () => {
    const { storage, save } = controllableStorage(fresh());
    await renderWithTrip(<TripScreen />, storage);
    await act(() => fireEvent.press(screen.getByRole('button', { name: "Can't find it" })));
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Go back' })));
    expect(screen.getByText('Bananas')).toBeTruthy();
    expect(save).not.toHaveBeenCalled();
  });
});

describe('A tap that fails to save (F10, R4)', () => {
  it('stays on the same item, says so, and works when tapped again', async () => {
    const { storage, save } = controllableStorage(fresh());
    await renderWithTrip(<TripScreen />, storage);

    save.mockRejectedValueOnce(new Error('disk full'));
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Got it' })));
    expect(screen.getByText('Bananas')).toBeTruthy();
    expect(screen.getByText('That tap was not saved. Please tap again.')).toBeTruthy();

    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Got it' })));
    expect(screen.getByText('Apples')).toBeTruthy();
    expect(screen.queryByText('That tap was not saved. Please tap again.')).toBeNull();
  });
});

describe('Redirects', () => {
  it('sends the shopper to store select when there is no trip', async () => {
    await renderWithTrip(<TripScreen />, controllableStorage(null).storage);
    expect(screen.getByText('redirect:/')).toBeTruthy();
  });
});

describe('Upload while shopping (F8, F11, F16)', () => {
  const SERVER_TRIP = '0b5e9c1a-1111-4111-8111-111111111111';

  it('uploads each saved tap, and files a report for "The shelf is empty"', async () => {
    const server = fakeSyncServer();
    const syncer = new TripSyncer(server.api, memoryUploadStore());
    const { storage } = controllableStorage(startTrip(SERVER_TRIP, samplePlan()));
    await renderWithTrip(<TripScreen />, storage, syncer);

    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Got it' })));
    await waitFor(() => expect(server.stored.size).toBe(1));

    await act(() => fireEvent.press(screen.getByRole('button', { name: "Can't find it" })));
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'The shelf is empty' })));
    await waitFor(() => expect(server.stored.size).toBe(3));
    const report = [...server.stored.values()].find((e) => e.payload.kind === 'report');
    expect(report?.payload).toMatchObject({ choice: 'report_empty', listItemId: 'a1-1' });
  });

  it('keeps working with no connection; nothing on screen waits for the upload', async () => {
    const server = fakeSyncServer();
    server.state.offline = true;
    const syncer = new TripSyncer(server.api, memoryUploadStore());
    await renderWithTrip(
      <TripScreen />,
      controllableStorage(startTrip(SERVER_TRIP, samplePlan())).storage,
      syncer,
    );
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Got it' })));
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Got it' })));
    expect(screen.getByText('Chickpeas')).toBeTruthy();
    expect(server.stored.size).toBe(0);
  });
});

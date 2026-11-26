import { describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen } from '@testing-library/react-native';

import { startTrip } from '@shoptimal/core';
import { samplePlan } from '@shoptimal/core/testing';

import { TripSyncer } from '@/features/sync/TripSyncer';
import { memoryUploadStore } from '@/features/sync/uploadStore';
import { fakeSyncServer } from '@/testing/fakeSyncServer';
import { controllableStorage, renderWithTrip } from '@/testing/renderWithTrip';

import Done from '@/app/done';

jest.mock('expo-sqlite/kv-store', () => ({ Storage: {} }));
const mockReplace = jest.fn();
jest.mock('expo-router', () => ({
  router: { replace: (...a: unknown[]) => mockReplace(...a), push: jest.fn() },
}));

describe('Checkout screen', () => {
  it('lists items not found, including "location unknown" ones (F4)', async () => {
    await renderWithTrip(<Done />, controllableStorage(startTrip('t1', samplePlan())).storage);
    expect(screen.getByText(/Not found: .*Bananas.*Za’atar/)).toBeTruthy();
  });

  it('a double tap on "Finish" clears the trip and navigates once', async () => {
    mockReplace.mockClear();
    const { storage, clear } = controllableStorage(startTrip('t1', samplePlan()));
    await renderWithTrip(<Done />, storage);
    await act(async () => {
      const button = screen.getByRole('button', { name: 'Finish' });
      fireEvent.press(button);
      fireEvent.press(button);
    });
    expect(clear).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/');
  });

  it('stays put and says so when the trip cannot be cleared', async () => {
    mockReplace.mockClear();
    const { storage, clear } = controllableStorage(startTrip('t1', samplePlan()));
    await renderWithTrip(<Done />, storage);
    clear.mockRejectedValueOnce(new Error('locked'));
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Finish' })));
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByText('Could not finish. Please tap again.')).toBeTruthy();
  });
});

const SERVER_TRIP = '0b5e9c1a-1111-4111-8111-111111111111';

describe('Checkout and upload (F11, F16)', () => {
  it('a trip finished offline is kept for upload, then cleared from the phone', async () => {
    mockReplace.mockClear();
    const server = fakeSyncServer();
    server.state.offline = true;
    const uploads = memoryUploadStore();
    const syncer = new TripSyncer(server.api, uploads);
    const { storage, base } = controllableStorage(startTrip(SERVER_TRIP, samplePlan()));
    await renderWithTrip(<Done />, storage, syncer);

    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Finish' })));
    expect(base.value).toBeNull();
    expect(uploads.value[SERVER_TRIP]?.trip).toBeDefined();
    expect(mockReplace).toHaveBeenCalledWith('/');

    server.state.offline = false;
    await syncer.sync(null);
    expect(server.finished).toEqual([SERVER_TRIP]);
    expect(uploads.value).toEqual({});
  });

  it('does not clear the trip when it cannot be kept for upload', async () => {
    mockReplace.mockClear();
    const uploads = memoryUploadStore();
    const syncer = new TripSyncer(fakeSyncServer().api, {
      load: uploads.load,
      save: async () => {
        throw new Error('disk full');
      },
    });
    const { storage, clear } = controllableStorage(startTrip(SERVER_TRIP, samplePlan()));
    await renderWithTrip(<Done />, storage, syncer);

    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Finish' })));
    expect(clear).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByText('Could not finish. Please tap again.')).toBeTruthy();
  });
});

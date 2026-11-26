import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { restoreTrip } from '@shoptimal/core';

import { controllableStorage, renderWithTrip } from '@/testing/renderWithTrip';
import { FIXTURE_STORE_ID, FIXTURE_TRIP_ID } from '@/testing/planTripServer';

import PlanRoute from '@/app/plan';

const mockReplace = jest.fn();
const DEFAULT_PARAMS = { store: 'demo', items: JSON.stringify(['milk', 'bananas']) };
let mockRouteParams = DEFAULT_PARAMS;

jest.mock('expo-sqlite/kv-store', () => ({ Storage: {} }));
jest.mock('expo-router', () => ({
  router: { replace: (...a: unknown[]) => mockReplace(...a), back: jest.fn() },
  useLocalSearchParams: () => mockRouteParams,
}));
// The route's only backend door, pointed at core's real plan-trip handler.
jest.mock('@/lib/supabase', () => {
  const { fakePlanTripServer: server } = jest.requireActual<
    typeof import('@/testing/planTripServer')
  >('@/testing/planTripServer');
  const invoke = server();
  return {
    isBackendConfigured: true,
    supabase: null,
    invokeEdgeFunction: (name: 'plan-trip', body: unknown) => invoke(name, body),
  };
});
jest.mock('@/config/stores', () => {
  const { FIXTURE_STORE_ID: id } = jest.requireActual<typeof import('@/testing/planTripServer')>(
    '@/testing/planTripServer',
  );
  return { pilotStore: (slug: string) => (slug === 'demo' ? { slug, id } : undefined) };
});

describe('Plan screen wired to plan-trip (F5, F10)', () => {
  beforeEach(() => {
    mockReplace.mockClear();
    mockRouteParams = DEFAULT_PARAMS;
  });

  it('plans on the server, saves the trip with the server’s id, then opens the first stop', async () => {
    const { storage, base } = controllableStorage();
    await renderWithTrip(<PlanRoute />, storage);
    expect(await screen.findByText('Aisle 1: bananas')).toBeTruthy();
    expect(screen.getByText('Aisle 7: milk')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Start shopping' }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/trip'));
    const saved = restoreTrip(base.value);
    expect(saved?.tripId).toBe(FIXTURE_TRIP_ID);
    expect(saved?.plan.storeId).toBe(FIXTURE_STORE_ID);
  });

  it('stays on the plan when the trip could not be saved', async () => {
    const { storage, save } = controllableStorage();
    save.mockRejectedValueOnce(new Error('disk full'));
    await renderWithTrip(<PlanRoute />, storage);
    await fireEvent.press(await screen.findByRole('button', { name: 'Start shopping' }));
    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(mockReplace).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Start shopping' })).toBeTruthy();
  });

  it('says the store is not set up when the build has no id for it', async () => {
    mockRouteParams = { store: 'hanover-coop', items: '["milk"]' };
    await renderWithTrip(<PlanRoute />, controllableStorage().storage);
    expect(await screen.findByText('This store is not set up yet.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start shopping' })).toBeNull();
  });
});

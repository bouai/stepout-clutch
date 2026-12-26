import ActiveTrackingScreen from '../ActiveTrackingScreen';
import * as geofencing from '../../geofencing';
import { fireEvent, renderWithProviders, stubFetch, waitFor } from '../../test-utils';

const ZONE = {
  id: 1,
  label: 'Office',
  latitude: 28.6,
  longitude: 77.3,
  radiusMeters: 200,
  triggerType: 'enter',
  notificationMessage: 'Arrived',
  isActive: true,
  tripId: null,
};

describe('Live tracking zones', () => {
  let register: jest.SpyInstance;
  beforeEach(() => {
    register = jest
      .spyOn(geofencing, 'startGeofencing')
      .mockResolvedValue({ ok: true, regionCount: 1 });
    stubFetch([
      { match: '/trips', body: [] },
      { match: '/geofence-triggers', body: [ZONE] },
    ]);
  });
  afterEach(() => register.mockRestore());

  const zoneFetches = () =>
    (global.fetch as jest.Mock).mock.calls.filter(([url]) =>
      String(url).endsWith('/geofence-triggers')
    ).length;

  it('does not re-register zones when a refetch brings back the same ones', async () => {
    const view = await renderWithProviders(<ActiveTrackingScreen />);

    await waitFor(() => expect(view.getByTestId('toggle-1')).toBeTruthy());
    await waitFor(() => expect(zoneFetches()).toBeGreaterThan(1));
    expect(register).toHaveBeenCalledTimes(1);
  });

  it('re-registers when a zone is paused', async () => {
    const view = await renderWithProviders(<ActiveTrackingScreen />);
    await waitFor(() => expect(view.getByTestId('toggle-1')).toBeTruthy());

    await fireEvent.press(view.getByTestId('toggle-1'));

    await waitFor(() => expect(register).toHaveBeenLastCalledWith([]));
  });

  it('shows the zones it last knew on return, instead of a spinner', async () => {
    const first = await renderWithProviders(<ActiveTrackingScreen />);
    await waitFor(() => expect(first.getByTestId('toggle-1')).toBeTruthy());
    await first.unmount();

    (global.fetch as jest.Mock).mockImplementation(() => new Promise(() => {}));
    const second = await renderWithProviders(<ActiveTrackingScreen />);
    expect(second.getByTestId('toggle-1')).toBeTruthy();
  });
});

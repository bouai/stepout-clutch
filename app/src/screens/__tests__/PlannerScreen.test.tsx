import { Alert } from 'react-native';

import PlannerScreen from '../PlannerScreen';
import { act, fireEvent, renderWithProviders, stubFetch, waitFor } from '../../test-utils';

// The real row only mounts Delete mid-swipe; here it is always there.
jest.mock('../../components/SwipeRow', () => {
  const { Pressable, View } = jest.requireActual('react-native');
  return {
    __esModule: true,
    default: ({ children, onDelete, testID }: Record<string, never>) => (
      <View>
        {children}
        <Pressable onPress={onDelete} testID={`${testID}-delete`} />
      </View>
    ),
  };
});

const todo = (over = {}) => ({
  id: 1,
  label: 'Charge laptop overnight',
  category: 'routine',
  isChecked: false,
  isWeatherTriggered: false,
  weatherCondition: null,
  inventoryItemId: null,
  tripId: null,
  ...over,
});
const item = (over = {}) => ({
  id: 1,
  name: 'Laptop',
  category: 'electronics',
  quantity: 1,
  isPacked: false,
  tripId: null,
  ...over,
});
const UMBRELLA = item({ id: 9, name: 'Umbrella', category: 'weather-gear' });
const UMBRELLA_TODO = todo({
  id: 5,
  label: 'Pack an umbrella — rain expected',
  isWeatherTriggered: true,
  weatherCondition: 'rain',
  inventoryItemId: 9,
});

function stub(checklist: unknown[], inventory: unknown[], extra: object[] = []) {
  return stubFetch([
    ...(extra as Parameters<typeof stubFetch>[0]),
    { match: '/trips', body: [] },
    { match: '/weather', body: { temperatureCelsius: 20, windSpeedKmh: 5, condition: 'rain' } },
    { match: '/checklist-items', body: checklist },
    { match: '/inventory-items', body: inventory },
  ]);
}

const requests = (method: string) =>
  (global.fetch as jest.Mock).mock.calls
    .filter(([, init]) => init?.method === method)
    .map(([url, init]) => ({
      path: String(url).replace(/^https?:\/\/[^/]+/, ''),
      body: init.body ? JSON.parse(init.body) : undefined,
    }));

describe('Get ready', () => {
  it('shows to-dos and things to pack as one list with one count', async () => {
    stub([todo({ isChecked: true })], [item(), item({ id: 2, name: 'Charger' })]);
    const view = await renderWithProviders(<PlannerScreen />);

    await waitFor(() => expect(view.getByText('Laptop')).toBeTruthy());
    expect(view.getByText('Charge laptop overnight')).toBeTruthy();
    expect(view.getByTestId('ready-progress').props.children).toBe('1 of 3 ready');
  });

  it('ticks a packed item without touching the to-do that shares its id', async () => {
    stub([todo()], [item()]);
    const view = await renderWithProviders(<PlannerScreen />);
    await waitFor(() => expect(view.getByText('Laptop')).toBeTruthy());

    await fireEvent.press(view.getByTestId('checkbox-pack-1'));

    expect(requests('PATCH')).toEqual([
      { path: '/inventory-items/1', body: { isPacked: true } },
    ]);
    expect(view.getByTestId('ready-progress').props.children).toBe('1 of 2 ready');
  });

  it('puts a tick back when it could not be saved', async () => {
    stub([], [item()], [{ match: '/inventory-items/1', body: null, ok: false }]);
    const view = await renderWithProviders(<PlannerScreen />);
    await waitFor(() => expect(view.getByText('Laptop')).toBeTruthy());

    await fireEvent.press(view.getByTestId('checkbox-pack-1'));

    await waitFor(() => expect(view.getByTestId('row-error-pack-1')).toBeTruthy());
    expect(view.getByTestId('ready-progress').props.children).toBe('0 of 1 ready');
  });

  it('shows the umbrella once, tagged for today', async () => {
    stub([UMBRELLA_TODO], [UMBRELLA]);
    const view = await renderWithProviders(<PlannerScreen />);

    await waitFor(() => expect(view.getByText('Umbrella')).toBeTruthy());
    expect(view.queryByText(/Pack an umbrella/)).toBeNull();
    expect(view.getByTestId('ready-progress').props.children).toBe('0 of 1 ready');
    await waitFor(() => expect(view.getByText('Today')).toBeTruthy());
  });

  it('deletes the hidden to-do along with the umbrella it stands for', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    stub([UMBRELLA_TODO], [UMBRELLA]);
    const view = await renderWithProviders(<PlannerScreen />);
    await waitFor(() => expect(view.getByText('Umbrella')).toBeTruthy());

    await fireEvent.press(view.getByTestId('pack-9-delete'));
    const buttons = alert.mock.calls.at(-1)?.[2] ?? [];
    await act(async () => {
      await buttons.find((b) => b.text === 'Delete')?.onPress?.();
    });

    expect(requests('DELETE').map((r) => r.path)).toEqual([
      '/inventory-items/9',
      '/checklist-items/5',
    ]);
    expect(view.queryByText(/umbrella/i)).toBeNull();
    alert.mockRestore();
  });

  it('adds something to pack from the same sheet as a to-do', async () => {
    stub([], [], [
      { match: '/inventory-items', method: 'POST', body: item({ id: 3, name: 'Keys' }) },
    ]);
    const view = await renderWithProviders(<PlannerScreen />);
    await waitFor(() => expect(view.getByTestId('checklist-empty')).toBeTruthy());

    await fireEvent.press(view.getByTestId('add-item-button'));
    await fireEvent.press(view.getByTestId('modal-kind-pack'));
    await fireEvent.changeText(view.getByTestId('modal-label-input'), 'Keys');
    await fireEvent.press(view.getByTestId('modal-add-button'));

    await waitFor(() => expect(view.getByText('Keys')).toBeTruthy());
    expect(requests('POST')).toEqual([
      { path: '/inventory-items', body: { name: 'Keys', category: 'other' } },
    ]);
  });
});

import AsyncStorage from '@react-native-async-storage/async-storage';

import InventoryScreen from '../InventoryScreen';
import { fireEvent, renderWithProviders, stubFetch, waitFor } from '../../test-utils';

const TRIPS = [
  { id: 1, name: 'Office' },
  { id: 2, name: 'Goa' },
];
const copy = (id: number, name: string, tripId: number | null) => ({
  id,
  name,
  category: 'electronics',
  quantity: 1,
  isPacked: false,
  tripId,
});

describe('Inventory', () => {
  afterEach(() => AsyncStorage.clear());

  it('shows something on two trips as one thing you own', async () => {
    stubFetch([
      { match: '/trips', body: TRIPS },
      { match: '/inventory-items', body: [copy(1, 'Laptop', 1), copy(2, 'laptop ', 2)] },
    ]);
    const view = await renderWithProviders(<InventoryScreen />);

    await waitFor(() => expect(view.getByText('Office, Goa')).toBeTruthy());
    expect(view.getAllByText(/^laptop/i)).toHaveLength(1);
  });

  it('adds an item to the selected trip, and only offers what is not on it', async () => {
    await AsyncStorage.setItem('stepout_selected_trip_id', '2');
    stubFetch([
      { match: '/trips', body: TRIPS },
      { match: '/inventory-items', method: 'POST', body: copy(9, 'Laptop', 2) },
      { match: '/inventory-items', body: [copy(1, 'Laptop', 1), copy(3, 'Camera', 2)] },
    ]);
    const view = await renderWithProviders(<InventoryScreen />);

    await waitFor(() => expect(view.getByTestId('add-to-trip-1')).toBeTruthy());
    expect(view.queryByTestId('add-to-trip-3')).toBeNull();

    await fireEvent.press(view.getByTestId('add-to-trip-1'));

    const post = (global.fetch as jest.Mock).mock.calls.find(([, i]) => i?.method === 'POST');
    expect(JSON.parse(post[1].body)).toEqual({
      name: 'Laptop',
      category: 'electronics',
      quantity: 1,
      tripId: 2,
    });
    await waitFor(() => expect(view.queryByTestId('add-to-trip-1')).toBeNull());
  });
});

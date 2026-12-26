import GuidanceCard from '../GuidanceCard';
import { dismissAllGuidance, resetGuidance } from '../../hooks/useGuidance';
import { act, fireEvent, renderWithSafeArea, waitFor } from '../../test-utils';

describe('GuidanceCard', () => {
  beforeEach(() => resetGuidance());

  it('goes away for good once dismissed', async () => {
    const view = await renderWithSafeArea(<GuidanceCard id="map" text="Save places." />);
    await waitFor(() => expect(view.getByText('Save places.')).toBeTruthy());

    await fireEvent.press(view.getByTestId('guidance-map-dismiss'));
    expect(view.queryByText('Save places.')).toBeNull();
  });

  it('is hidden after guided setup, and comes back when tips are replayed', async () => {
    const view = await renderWithSafeArea(<GuidanceCard id="map" text="Save places." />);
    await waitFor(() => expect(view.getByText('Save places.')).toBeTruthy());

    await act(() => dismissAllGuidance());
    expect(view.queryByText('Save places.')).toBeNull();

    await act(() => resetGuidance());
    expect(view.getByText('Save places.')).toBeTruthy();
  });
});

// Exercises the real AuthContext + LoginScreen, opting out of the global mock.
jest.unmock('../../context/AuthContext');

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Text } from 'react-native';

import { AuthProvider, useAuth } from '../AuthContext';
import LoginScreen from '../../screens/LoginScreen';
import {
  fireEvent,
  renderWithSafeArea,
  stubFetch,
  waitFor,
} from '../../test-utils';

const SESSION_KEY = 'stepout_session_token';

/** Flush a pending render so a following press reads fresh state (React 19). */
const settle = () => waitFor(() => {});

function Probe() {
  const { user, ready, offline, retry } = useAuth();
  return (
    <>
      <Text testID="offline">{String(offline)}</Text>
      <Text testID="retry" onPress={retry}>
        retry
      </Text>
      <Text testID="ready">{String(ready)}</Text>
      <Text testID="email">{user?.email ?? 'none'}</Text>
    </>
  );
}

function renderApp() {
  return renderWithSafeArea(
    <AuthProvider>
      <Probe />
      <LoginScreen />
    </AuthProvider>
  );
}

describe('AuthContext + LoginScreen', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('starts signed out when there is no stored session', async () => {
    stubFetch([]);
    const view = await renderApp();

    await waitFor(() => expect(view.getByTestId('ready').props.children).toBe('true'));
    expect(view.getByTestId('email').props.children).toBe('none');
  });

  it('restores a stored session by validating it', async () => {
    await AsyncStorage.setItem(SESSION_KEY, 'stored-token');
    stubFetch([{ match: '/auth/me', body: { id: 1, email: 'me@example.com' } }]);
    const view = await renderApp();

    await waitFor(() =>
      expect(view.getByTestId('email').props.children).toBe('me@example.com')
    );
  });

  it('signs out if the stored session no longer validates', async () => {
    await AsyncStorage.setItem(SESSION_KEY, 'stale-token');
    stubFetch([{ match: '/auth/me', body: null, ok: false, status: 401 }]);
    const view = await renderApp();

    await waitFor(() => expect(view.getByTestId('ready').props.children).toBe('true'));
    expect(view.getByTestId('email').props.children).toBe('none');
  });

  it('completes local sign-in in two taps, with no inbox', async () => {
    stubFetch([
      { match: '/auth/request-link', body: { sent: false, emailEnabled: false, devToken: 'magic' }, method: 'POST' },
      { match: '/auth/verify', body: { sessionToken: 'sess', user: { id: 2, email: 'new@example.com' } }, method: 'POST' },
      { match: '/auth/me', body: { id: 2, email: 'new@example.com' } },
    ]);
    const view = await renderApp();
    await waitFor(() => expect(view.getByTestId('ready').props.children).toBe('true'));

    // The welcome screen reveals the email path behind "Sync with email".
    await fireEvent.press(view.getByTestId('login-email-toggle'));
    await settle();
    await fireEvent.changeText(view.getByTestId('login-email-input'), 'new@example.com');
    await settle();
    await fireEvent.press(view.getByTestId('login-send-button'));

    await waitFor(() => expect(view.getByTestId('login-continue-button')).toBeTruthy());
    await fireEvent.press(view.getByTestId('login-continue-button'));

    await waitFor(() =>
      expect(view.getByTestId('email').props.children).toBe('new@example.com')
    );
    expect(await AsyncStorage.getItem(SESSION_KEY)).toBe('sess');
  });

  it('surfaces a server error when the link cannot be requested', async () => {
    stubFetch([{ match: '/auth/request-link', body: null, ok: false, method: 'POST' }]);
    const view = await renderApp();
    await waitFor(() => expect(view.getByTestId('ready').props.children).toBe('true'));

    await fireEvent.press(view.getByTestId('login-email-toggle'));
    await settle();
    await fireEvent.changeText(view.getByTestId('login-email-input'), 'x@y.com');
    await settle();
    await fireEvent.press(view.getByTestId('login-send-button'));

    await waitFor(() => expect(view.getByTestId('login-error')).toBeTruthy());
  });

  it('keeps the session when the server is only away, and recovers on retry', async () => {
    await AsyncStorage.setItem(SESSION_KEY, 'only-key-to-this-account');
    (global.fetch as jest.Mock).mockRejectedValue(new TypeError('Network request failed'));
    const view = await renderApp();

    await waitFor(() => expect(view.getByTestId('offline').props.children).toBe('true'));
    expect(await AsyncStorage.getItem(SESSION_KEY)).toBe('only-key-to-this-account');

    stubFetch([{ match: '/auth/me', body: { id: 1, email: 'me@example.com' } }]);
    await fireEvent.press(view.getByTestId('retry'));
    await waitFor(() =>
      expect(view.getByTestId('email').props.children).toBe('me@example.com')
    );
    expect(view.getByTestId('offline').props.children).toBe('false');
  });

  it('starts a guest on an account of their own', async () => {
    stubFetch([
      {
        match: '/auth/guest',
        method: 'POST',
        body: { sessionToken: 'g', user: { id: 3, email: 'ab12@guest.stepout.invalid' } },
      },
    ]);
    const view = await renderApp();
    await waitFor(() => expect(view.getByTestId('ready').props.children).toBe('true'));

    await fireEvent.press(view.getByTestId('login-get-started-button'));

    await waitFor(() =>
      expect(view.getByTestId('email').props.children).toBe('ab12@guest.stepout.invalid')
    );
    expect(await AsyncStorage.getItem(SESSION_KEY)).toBe('g');
  });

  async function askForCode(view: Awaited<ReturnType<typeof renderApp>>) {
    await waitFor(() => expect(view.getByTestId('ready').props.children).toBe('true'));
    await fireEvent.press(view.getByTestId('login-email-toggle'));
    await fireEvent.changeText(view.getByTestId('login-email-input'), 'me@example.com');
    await fireEvent.press(view.getByTestId('login-send-button'));
  }

  it('signs in with the emailed code when the server sends one', async () => {
    stubFetch([
      { match: '/auth/request-link', body: { sent: true, emailEnabled: true, devToken: null } },
      {
        match: '/auth/verify',
        body: { sessionToken: 's', user: { id: 4, email: 'me@example.com' } },
      },
    ]);
    const view = await renderApp();
    await askForCode(view);

    await waitFor(() => expect(view.getByTestId('login-code-input')).toBeTruthy());
    await fireEvent.changeText(view.getByTestId('login-code-input'), '123456');
    await fireEvent.press(view.getByTestId('login-continue-button'));

    await waitFor(() =>
      expect(view.getByTestId('email').props.children).toBe('me@example.com')
    );
    const verify = (global.fetch as jest.Mock).mock.calls.find(([url]) =>
      String(url).endsWith('/auth/verify')
    );
    expect(JSON.parse(verify[1].body)).toEqual({ email: 'me@example.com', code: '123456' });
  });

  it('says so when the server has no email set up', async () => {
    stubFetch([
      { match: '/auth/request-link', body: { sent: false, emailEnabled: false, devToken: null } },
    ]);
    const view = await renderApp();
    await askForCode(view);

    await waitFor(() => expect(view.getByTestId('login-error')).toBeTruthy());
    expect(view.queryByTestId('login-code-input')).toBeNull();
  });
});

import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import AppBackground from '../components/AppBackground';
import GlassCard from '../components/GlassCard';
import { Button, TextField } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { colors, spacing } from '../theme';

/**
 * Welcome + sign in.
 *
 * StepOut must never block a new user behind an inbox. "Get Started" makes a
 * guest account at once. "Sync with email" ties trips to an address instead: a
 * deployed server emails a code to type in, and a local one finishes in a tap.
 */
export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const { startAsGuest, requestLink, verify } = useAuth();

  const [mode, setMode] = useState<'welcome' | 'email' | 'link'>('welcome');
  const [email, setEmail] = useState('');
  const [devToken, setDevToken] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canSubmitEmail = /.+@.+\..+/.test(email.trim()) && !busy;

  async function guestStart() {
    setBusy(true);
    setError(null);
    const ok = await startAsGuest();
    setBusy(false);
    if (!ok) setError('Could not reach the server. Check your connection and try again.');
  }

  async function sendLink() {
    if (!canSubmitEmail) return;
    setBusy(true);
    setError(null);
    const result = await requestLink(email.trim());
    setBusy(false);
    if (!result) {
      setError('Could not send a code. Wait a minute and try again.');
      return;
    }
    if (!result.sent && !result.devToken) {
      setError('Email sign-in is not set up on this server yet. Use Get Started instead.');
      return;
    }
    setDevToken(result.devToken);
    setCode('');
    setMode('link');
  }

  async function finishSignIn() {
    setBusy(true);
    setError(null);
    const ok = await verify(
      devToken ? { token: devToken } : { email: email.trim(), code: code.trim() }
    );
    setBusy(false);
    if (!ok) setError('That did not work. Check the code, or go back for a new one.');
  }

  return (
    <AppBackground>
      <View
        style={[
          styles.container,
          { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.lg },
        ]}
      >
        <View style={styles.hero}>
          <View style={styles.logoBadge}>
            <Text style={styles.logoGlyph}>🧭</Text>
          </View>
          <Text style={styles.brand}>StepOut</Text>
          <Text style={styles.tagline}>
            Know what to take.{'\n'}Know when to leave.{'\n'}Never forget the important stuff.
          </Text>
        </View>

        <View style={styles.actions}>
          {mode === 'welcome' && (
            <>
              <Button
                label="Get Started"
                onPress={guestStart}
                loading={busy}
                testID="login-get-started-button"
              />
              <Button
                label="Sync with email"
                variant="ghost"
                onPress={() => {
                  setMode('email');
                  setError(null);
                }}
                testID="login-email-toggle"
              />
            </>
          )}

          {mode === 'email' && (
            <GlassCard style={styles.emailCard}>
              <Text style={styles.emailTitle}>Sync your trips</Text>
              <Text style={styles.emailHint}>
                Enter your email and we'll keep your trips on this address.
              </Text>
              <TextField
                value={email}
                onChangeText={setEmail}
                placeholder="you@example.com"
                keyboardType="email-address"
                autoCapitalize="none"
                testID="login-email-input"
              />
              <Button
                label="Continue"
                onPress={sendLink}
                disabled={!canSubmitEmail}
                loading={busy}
                testID="login-send-button"
              />
              <Button
                label="Back"
                variant="ghost"
                onPress={() => {
                  setMode('welcome');
                  setError(null);
                }}
                testID="login-back-button"
              />
            </GlassCard>
          )}

          {mode === 'link' && (
            <GlassCard style={styles.emailCard}>
              <Text style={styles.emailTitle}>
                {devToken ? 'Almost there' : 'Check your email'}
              </Text>
              <Text style={styles.emailHint}>
                {devToken
                  ? 'Tap continue to finish signing in.'
                  : `We sent a six-digit code to ${email.trim()}.`}
              </Text>
              {!devToken && (
                <TextField
                  value={code}
                  onChangeText={setCode}
                  placeholder="123456"
                  keyboardType="number-pad"
                  testID="login-code-input"
                />
              )}
              <Button
                label={devToken ? 'Continue' : 'Sign in'}
                onPress={finishSignIn}
                disabled={!devToken && !/^\d{6}$/.test(code.trim())}
                loading={busy}
                testID="login-continue-button"
              />
              <Button
                label="Use a different email"
                variant="ghost"
                onPress={() => {
                  setMode('email');
                  setDevToken(null);
                  setError(null);
                }}
              />
            </GlassCard>
          )}

          {error && (
            <Text style={styles.error} testID="login-error">
              {error}
            </Text>
          )}
        </View>
      </View>
    </AppBackground>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    paddingHorizontal: spacing.lg,
    justifyContent: 'space-between',
  },
  hero: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  logoBadge: {
    width: 72,
    height: 72,
    borderRadius: 22,
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  logoGlyph: { fontSize: 34 },
  brand: {
    fontSize: 44,
    fontWeight: '800',
    letterSpacing: -1,
    color: colors.textPrimary,
    marginBottom: spacing.md,
  },
  tagline: {
    fontSize: 19,
    lineHeight: 28,
    fontWeight: '600',
    color: colors.textSecondary,
  },
  actions: {
    gap: spacing.sm,
  },
  emailCard: {
    padding: spacing.md,
    gap: spacing.sm,
  },
  emailTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  emailHint: {
    fontSize: 14,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  error: {
    color: colors.danger,
    backgroundColor: colors.dangerSoft,
    borderRadius: 12,
    padding: spacing.sm,
    marginTop: spacing.sm,
    textAlign: 'center',
  },
});

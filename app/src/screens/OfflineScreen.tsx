import { StyleSheet, Text, View } from 'react-native';

import AppBackground from '../components/AppBackground';
import { Button } from '../components/ui';
import { isLocalOnly } from '../api';
import { spacing, typography, colors } from '../theme';

/** Shown to someone who is signed in when the server cannot be reached. */
export default function OfflineScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <AppBackground>
      <View style={styles.container} testID="offline-screen">
        <Text style={styles.title}>Can't reach StepOut</Text>
        <Text style={styles.body}>
          {isLocalOnly
            ? 'This build points at localhost, which a phone cannot see.'
            : 'Your trips are safe. Check your connection, or give the server a minute to wake up.'}
        </Text>
        <Button label="Try again" onPress={onRetry} testID="offline-retry" />
      </View>
    </AppBackground>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  title: typography.heading,
  body: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.textSecondary,
  },
});

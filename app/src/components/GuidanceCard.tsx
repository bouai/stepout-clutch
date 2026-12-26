import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useGuidance, type GuidanceId } from '../hooks/useGuidance';
import { colors, radius, spacing } from '../theme';

interface GuidanceCardProps {
  /** Stable id — the card shows once per user, then never again. */
  id: GuidanceId;
  /** One short sentence; the screen itself should explain the rest. */
  text: string;
}

/**
 * A one-line, dismissible hint shown the first time someone reaches a tab.
 *
 * It used to be a titled card a third of the screen tall, on all five tabs in
 * a row. Anyone who finishes the guided setup now never sees it at all.
 */
export default function GuidanceCard({ id, text }: GuidanceCardProps) {
  const { ready, dismissed, dismiss } = useGuidance(id);

  if (!ready || dismissed) return null;

  return (
    <View style={styles.card} testID={`guidance-${id}`}>
      <Text style={styles.text}>{text}</Text>
      <Pressable
        onPress={dismiss}
        testID={`guidance-${id}-dismiss`}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="Dismiss tip"
      >
        <Text style={styles.dismiss}>✕</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.accentSoft,
    borderRadius: radius.sm,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.md,
  },
  text: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
    color: colors.textSecondary,
  },
  dismiss: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.textSecondary,
  },
});

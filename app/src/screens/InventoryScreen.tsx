import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import GlassCard from '../components/GlassCard';
import GuidanceCard from '../components/GuidanceCard';
import ListState, { type LoadStatus } from '../components/ListState';
import ScreenContainer from '../components/ScreenContainer';
import Sheet from '../components/Sheet';
import SwipeRow from '../components/SwipeRow';
import TripSwitcher from '../components/TripSwitcher';
import { Button, Chip, SectionLabel, TextField } from '../components/ui';
import { useTripContext } from '../context/TripContext';
import { useCachedResource } from '../hooks/useCachedResource';
import { apiRequest, describeError } from '../api';
import type { InventoryCategory, InventoryItem } from '../types/models';
import { colors, radius, spacing } from '../theme';
import { itemIcon } from '../utils/itemIcon';

const INVENTORY_CATEGORIES: { value: InventoryCategory; label: string }[] = [
  { value: 'electronics', label: 'Electronics' },
  { value: 'documents', label: 'Documents' },
  { value: 'weather-gear', label: 'Weather gear' },
  { value: 'other', label: 'Other' },
];

/** Something you own, however many trips' lists it is on. */
interface Essential {
  key: string;
  name: string;
  category: InventoryCategory;
  copies: InventoryItem[];
}

/**
 * Each trip keeps its own copy of an item, because each is packed separately.
 * Here they are one thing you own, so copies with the same name are grouped.
 */
function groupEssentials(items: InventoryItem[]): Essential[] {
  const byName = new Map<string, Essential>();
  for (const item of items) {
    const key = item.name.trim().toLowerCase();
    const existing = byName.get(key);
    if (existing) existing.copies.push(item);
    else byName.set(key, { key, name: item.name, category: item.category, copies: [item] });
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export default function InventoryScreen() {
  const { trips, currentTripId } = useTripContext();
  const currentTrip = trips.find((trip) => trip.id === currentTripId);

  const {
    data,
    status: fetchStatus,
    error: loadError,
    refetch,
    mutate,
  } = useCachedResource<InventoryItem[]>('inventory:all', '/inventory-items');
  const essentials = groupEssentials(data ?? []);

  const [refreshing, setRefreshing] = useState(false);
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});

  const [modalVisible, setModalVisible] = useState(false);
  const [modalName, setModalName] = useState('');
  const [modalCategory, setModalCategory] = useState<InventoryCategory | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalSubmitting, setModalSubmitting] = useState(false);

  const status: LoadStatus =
    fetchStatus === 'loading'
      ? 'loading'
      : fetchStatus === 'error'
        ? 'error'
        : essentials.length === 0
          ? 'empty'
          : 'ready';

  async function handleRefresh() {
    setRefreshing(true);
    await refetch();
    setRefreshing(false);
  }

  useFocusEffect(
    useCallback(() => {
      refetch();
    }, [refetch])
  );

  function setRowError(key: string, message: string | null) {
    setRowErrors((prev) => {
      const next = { ...prev };
      if (message === null) delete next[key];
      else next[key] = message;
      return next;
    });
  }

  function tripNames(essential: Essential): string[] {
    return trips
      .filter((trip) => essential.copies.some((copy) => copy.tripId === trip.id))
      .map((trip) => trip.name);
  }

  async function addToTrip(essential: Essential) {
    if (currentTripId === null) return;
    setRowError(essential.key, null);
    try {
      const created = await apiRequest<InventoryItem>('/inventory-items', {
        method: 'POST',
        body: {
          name: essential.name,
          category: essential.category,
          quantity: essential.copies[0].quantity,
          tripId: currentTripId,
        },
      });
      mutate((prev) => [...(prev ?? []), created]);
    } catch {
      setRowError(essential.key, 'Could not add it to this trip');
    }
  }

  function confirmDelete(essential: Essential) {
    const lists = tripNames(essential);
    Alert.alert(
      'Delete item?',
      `Delete "${essential.name}"?${
        lists.length > 0 ? ` It also comes off the list for ${lists.join(', ')}.` : ''
      } This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => performDelete(essential) },
      ]
    );
  }

  async function performDelete(essential: Essential) {
    const ids = new Set(essential.copies.map((copy) => copy.id));
    const previous = data ?? [];
    setRowError(essential.key, null);
    mutate((prev) => (prev ?? []).filter((item) => !ids.has(item.id)));
    try {
      await Promise.all(
        [...ids].map((id) => apiRequest<void>(`/inventory-items/${id}`, { method: 'DELETE' }))
      );
    } catch {
      mutate(() => previous);
      setRowError(essential.key, 'Could not delete');
      // Some copies may be gone; let the server say which.
      refetch();
    }
  }

  function openAddModal() {
    setModalName('');
    setModalCategory(null);
    setModalError(null);
    setModalVisible(true);
  }

  function closeAddModal() {
    setModalVisible(false);
    setModalName('');
    setModalCategory(null);
    setModalError(null);
  }

  async function submitAddItem() {
    const trimmed = modalName.trim();
    if (trimmed.length === 0 || modalCategory === null) return;

    setModalSubmitting(true);
    setModalError(null);
    try {
      const created = await apiRequest<InventoryItem>('/inventory-items', {
        method: 'POST',
        body: {
          name: trimmed,
          category: modalCategory,
          ...(currentTripId !== null ? { tripId: currentTripId } : {}),
        },
      });
      mutate((prev) => [...(prev ?? []), created]);
      closeAddModal();
    } catch (error) {
      setModalError(describeError(error));
    } finally {
      setModalSubmitting(false);
    }
  }

  const canSubmitModal = modalName.trim().length > 0 && modalCategory !== null;

  return (
    <ScreenContainer
      title="Inventory"
      onRefresh={handleRefresh}
      refreshing={refreshing}
      testID="inventory-scroll"
    >
      <TripSwitcher />

      <GuidanceCard id="inventory" text="Things you own. Add one to a trip and it joins that list." />

      <View style={styles.summaryRow}>
        <Text style={styles.summaryTitle}>Your essentials</Text>
        <Pressable style={styles.addPill} onPress={openAddModal} testID="add-item-button">
          <Text style={styles.addPillText}>＋ New item</Text>
        </Pressable>
      </View>

      <GlassCard style={styles.listCard} tone="hero">
        {status === 'ready' && (
          <Text style={styles.summary} testID="inventory-hint">
            {currentTrip
              ? `Add anything here to your ${currentTrip.name} list.`
              : 'Pick a trip above to add these to its list.'}
          </Text>
        )}
        {status !== 'ready' && (
          <ListState
            status={status}
            emptyMessage="Nothing here yet. Add your first item — a laptop, a charger, an umbrella — and trips can pack it for you."
            errorMessage={loadError ?? undefined}
            onRetry={refetch}
            testIDPrefix="inventory"
          />
        )}
        {status === 'empty' && (
          <View style={styles.emptyCta}>
            <Button label="Add your first item" icon="＋" onPress={openAddModal} />
          </View>
        )}
        {status === 'ready' &&
          essentials.map((essential) => {
            const lists = tripNames(essential);
            const onThisTrip = essential.copies.some((copy) => copy.tripId === currentTripId);
            return (
              <View key={essential.key} style={styles.row}>
                <SwipeRow
                  onDelete={() => confirmDelete(essential)}
                  testID={`item-${essential.copies[0].id}`}
                >
                  <View style={styles.rowMain}>
                    <Text style={styles.rowIcon}>
                      {itemIcon(essential.name, essential.category)}
                    </Text>
                    <View style={styles.rowText}>
                      <Text style={styles.name}>{essential.name}</Text>
                      {lists.length > 0 && (
                        <Text style={styles.lists}>{lists.join(', ')}</Text>
                      )}
                    </View>
                    {currentTrip &&
                      (onThisTrip ? (
                        <Text style={styles.onList}>✓ On list</Text>
                      ) : (
                        <Pressable
                          style={styles.addPill}
                          onPress={() => addToTrip(essential)}
                          testID={`add-to-trip-${essential.copies[0].id}`}
                          accessibilityLabel={`Add ${essential.name} to ${currentTrip.name}`}
                        >
                          <Text style={styles.addPillText}>＋ Add</Text>
                        </Pressable>
                      ))}
                  </View>
                </SwipeRow>
                {rowErrors[essential.key] && (
                  <Text
                    style={styles.rowError}
                    testID={`row-error-${essential.copies[0].id}`}
                  >
                    {rowErrors[essential.key]}
                  </Text>
                )}
              </View>
            );
          })}
      </GlassCard>

      <Sheet
        visible={modalVisible}
        onClose={closeAddModal}
        title="Add an item"
        subtitle={currentTrip ? `It also goes on your ${currentTrip.name} list.` : undefined}
        testID="inventory-add-sheet"
        footer={
          <>
            <Button
              label="Cancel"
              variant="secondary"
              onPress={closeAddModal}
              testID="modal-cancel-button"
              style={styles.footerBtn}
            />
            <Button
              label="Add item"
              onPress={submitAddItem}
              disabled={!canSubmitModal}
              loading={modalSubmitting}
              testID="modal-add-button"
              style={styles.footerBtn}
            />
          </>
        }
      >
        <View style={styles.fieldGroup}>
          <SectionLabel>Item name</SectionLabel>
          <TextField
            value={modalName}
            onChangeText={setModalName}
            placeholder="e.g. Laptop charger"
            autoFocus
            testID="modal-name-input"
          />
        </View>
        <View style={styles.fieldGroup}>
          <SectionLabel>Category</SectionLabel>
          <View style={styles.categoryGrid}>
            {INVENTORY_CATEGORIES.map((cat) => (
              <Chip
                key={cat.value}
                label={cat.label}
                selected={modalCategory === cat.value}
                onPress={() => setModalCategory(cat.value)}
                testID={`modal-category-${cat.value}`}
              />
            ))}
          </View>
        </View>
        {modalError && (
          <Text style={styles.rowError} testID="modal-error">
            {modalError}
          </Text>
        )}
      </Sheet>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm,
  },
  summaryTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  addPill: {
    backgroundColor: colors.accentSoft,
    borderWidth: 1,
    borderColor: colors.accentBorder,
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  addPillText: {
    color: colors.accent,
    fontWeight: '700',
    fontSize: 14,
  },
  listCard: {
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  summary: {
    fontSize: 13,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  emptyCta: {
    marginTop: spacing.md,
  },
  row: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.glassBorder,
  },
  rowMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowIcon: {
    fontSize: 18,
  },
  rowText: {
    flex: 1,
  },
  name: {
    color: colors.textPrimary,
    fontSize: 15,
  },
  lists: {
    color: colors.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
  onList: {
    color: colors.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  rowError: {
    fontSize: 12,
    color: colors.danger,
    marginTop: 4,
  },
  fieldGroup: {
    gap: spacing.sm,
  },
  categoryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  footerBtn: { flex: 1 },
});

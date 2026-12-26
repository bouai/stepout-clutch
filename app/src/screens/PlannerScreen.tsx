import { useFocusEffect } from '@react-navigation/native';
import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import GlassCard from '../components/GlassCard';
import ListState, { type LoadStatus } from '../components/ListState';
import ScreenContainer from '../components/ScreenContainer';
import Sheet from '../components/Sheet';
import SwipeRow from '../components/SwipeRow';
import TripSwitcher from '../components/TripSwitcher';
import GuidanceCard from '../components/GuidanceCard';
import { Button, Checkbox, Chip, SectionLabel, TextField } from '../components/ui';
import { apiRequest, describeError } from '../api';
import { useTripContext } from '../context/TripContext';
import { useCachedResource } from '../hooks/useCachedResource';
import type {
  ChecklistCategory,
  ChecklistItem,
  InventoryCategory,
  InventoryItem,
  Weather,
} from '../types/models';
import { colors, radius, spacing } from '../theme';
import { buildReadyList, weatherTodoFor, type ReadyRow } from '../utils/readyList';

const DEFAULT_LATITUDE = 28.6139;
const DEFAULT_LONGITUDE = 77.209;

type WeatherStatus = 'loading' | 'ready' | 'unavailable';

type Kind = ReadyRow['kind'];

const CATEGORIES: {
  todo: { value: ChecklistCategory; label: string }[];
  pack: { value: InventoryCategory; label: string }[];
} = {
  todo: [
    { value: 'weather', label: 'Weather' },
    { value: 'routine', label: 'Routine' },
    { value: 'documents', label: 'Documents' },
    { value: 'other', label: 'Other' },
  ],
  pack: [
    { value: 'electronics', label: 'Electronics' },
    { value: 'documents', label: 'Documents' },
    { value: 'weather-gear', label: 'Weather gear' },
    { value: 'other', label: 'Other' },
  ],
};

const SECTIONS: { kind: Kind; title: string }[] = [
  { kind: 'todo', title: 'To do' },
  { kind: 'pack', title: 'To pack' },
];

async function resolveCoordinates(): Promise<{
  latitude: number;
  longitude: number;
  usedDefault: boolean;
}> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      return { latitude: DEFAULT_LATITUDE, longitude: DEFAULT_LONGITUDE, usedDefault: true };
    }
    const position = await Location.getCurrentPositionAsync();
    return {
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
      usedDefault: false,
    };
  } catch {
    return { latitude: DEFAULT_LATITUDE, longitude: DEFAULT_LONGITUDE, usedDefault: true };
  }
}

const rowPath = (row: ReadyRow) =>
  row.kind === 'todo' ? `/checklist-items/${row.id}` : `/inventory-items/${row.id}`;

export default function PlannerScreen() {
  const { trips, currentTripId, maybeResetChecklist } = useTripContext();
  const currentTrip = trips.find((trip) => trip.id === currentTripId);

  const [weather, setWeather] = useState<Weather | null>(null);
  const [weatherStatus, setWeatherStatus] = useState<WeatherStatus>('loading');
  const cacheKey = currentTripId ?? 'all';
  const {
    data: checklistData,
    status: checklistFetch,
    error: checklistError,
    refetch: refetchChecklist,
    mutate: mutateChecklist,
  } = useCachedResource<ChecklistItem[]>(
    `checklist:${cacheKey}`,
    currentTripId !== null ? `/checklist-items?tripId=${currentTripId}` : '/checklist-items'
  );
  const {
    data: inventoryData,
    status: inventoryFetch,
    error: inventoryError,
    refetch: refetchInventory,
    mutate: mutateInventory,
  } = useCachedResource<InventoryItem[]>(
    `inventory:${cacheKey}`,
    currentTripId !== null ? `/inventory-items?tripId=${currentTripId}` : '/inventory-items'
  );
  const checklistItems = checklistData ?? [];
  const inventoryItems = inventoryData ?? [];
  const rows = buildReadyList(checklistItems, inventoryItems);
  const [refreshing, setRefreshing] = useState(false);

  // Half a list would read as the whole one, so wait for both and fail if
  // either did.
  const fetches = [checklistFetch, inventoryFetch];
  const listStatus: LoadStatus = fetches.includes('error')
    ? 'error'
    : fetches.includes('loading')
      ? 'loading'
      : rows.length === 0
        ? 'empty'
        : 'ready';

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingLabel, setEditingLabel] = useState('');
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});

  const [modalVisible, setModalVisible] = useState(false);
  const [modalLabel, setModalLabel] = useState('');
  const [modalKind, setModalKind] = useState<Kind>('todo');
  const [modalCategory, setModalCategory] = useState<ChecklistCategory | InventoryCategory>(
    'other'
  );
  const [modalError, setModalError] = useState<string | null>(null);
  const [modalSubmitting, setModalSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadWeather() {
      const { latitude, longitude } = await resolveCoordinates();
      if (cancelled) return;
      try {
        const data = await apiRequest<Weather>('/weather', {
          query: { lat: latitude, lon: longitude },
        });
        if (!cancelled) {
          setWeather(data);
          setWeatherStatus('ready');
        }
      } catch {
        if (!cancelled) setWeatherStatus('unavailable');
      }
    }
    loadWeather();
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshLists = useCallback(async () => {
    if (currentTripId !== null) {
      await maybeResetChecklist(currentTripId);
    }
    await Promise.all([refetchChecklist(), refetchInventory()]);
  }, [currentTripId, maybeResetChecklist, refetchChecklist, refetchInventory]);

  async function handleRefresh() {
    setRefreshing(true);
    await refreshLists();
    setRefreshing(false);
  }

  useFocusEffect(
    useCallback(() => {
      refreshLists();
    }, [refreshLists])
  );

  async function retry() {
    await Promise.all([refetchChecklist(), refetchInventory()]);
  }

  function clearRowError(key: string) {
    setRowErrors((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  function failRow(key: string, message: string) {
    setRowErrors((prev) => ({ ...prev, [key]: message }));
  }

  /** Applies a tick locally, along with anything linked to it, as the API does. */
  function applyDone(row: ReadyRow, done: boolean) {
    if (row.kind === 'todo') {
      const linkedId = checklistItems.find((item) => item.id === row.id)?.inventoryItemId;
      mutateChecklist((prev) =>
        (prev ?? []).map((item) => (item.id === row.id ? { ...item, isChecked: done } : item))
      );
      if (linkedId != null) {
        mutateInventory((prev) =>
          (prev ?? []).map((item) => (item.id === linkedId ? { ...item, isPacked: done } : item))
        );
      }
      return;
    }
    mutateInventory((prev) =>
      (prev ?? []).map((item) => (item.id === row.id ? { ...item, isPacked: done } : item))
    );
    mutateChecklist((prev) =>
      (prev ?? []).map((item) =>
        item.inventoryItemId === row.id ? { ...item, isChecked: done } : item
      )
    );
  }

  async function toggleDone(row: ReadyRow) {
    clearRowError(row.key);
    applyDone(row, !row.done);
    try {
      await apiRequest(rowPath(row), {
        method: 'PATCH',
        body: row.kind === 'todo' ? { isChecked: !row.done } : { isPacked: !row.done },
      });
    } catch {
      applyDone(row, row.done);
      failRow(row.key, 'Could not save change');
    }
  }

  function beginLabelEdit(row: ReadyRow) {
    clearRowError(row.key);
    setEditingKey(row.key);
    setEditingLabel(row.label);
  }

  function applyLabel(row: ReadyRow, label: string) {
    if (row.kind === 'todo') {
      mutateChecklist((prev) =>
        (prev ?? []).map((item) => (item.id === row.id ? { ...item, label } : item))
      );
    } else {
      mutateInventory((prev) =>
        (prev ?? []).map((item) => (item.id === row.id ? { ...item, name: label } : item))
      );
    }
  }

  async function commitLabelEdit(row: ReadyRow) {
    const trimmed = editingLabel.trim();
    setEditingKey(null);
    if (trimmed.length === 0 || trimmed === row.label) return;

    applyLabel(row, trimmed);
    try {
      await apiRequest(rowPath(row), {
        method: 'PATCH',
        body: row.kind === 'todo' ? { label: trimmed } : { name: trimmed },
      });
    } catch {
      applyLabel(row, row.label);
      failRow(row.key, 'Could not save change');
    }
  }

  function confirmDelete(row: ReadyRow) {
    Alert.alert('Delete item?', `Delete "${row.label}"? This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => performDelete(row) },
    ]);
  }

  async function performDelete(row: ReadyRow) {
    clearRowError(row.key);
    // An umbrella row also stands in for "Pack an umbrella". Remove both, or
    // the to-do would surface as the row it replaced disappears.
    const item =
      row.kind === 'pack' ? inventoryItems.find((candidate) => candidate.id === row.id) : undefined;
    const todoId = row.kind === 'todo' ? row.id : item && weatherTodoFor(item, checklistItems)?.id;

    const previousChecklist = checklistItems;
    const previousInventory = inventoryItems;
    mutateChecklist((prev) => (prev ?? []).filter((todo) => todo.id !== todoId));
    if (row.kind === 'pack') {
      mutateInventory((prev) => (prev ?? []).filter((candidate) => candidate.id !== row.id));
    }
    try {
      await apiRequest<void>(rowPath(row), { method: 'DELETE' });
      if (row.kind === 'pack' && todoId !== undefined) {
        await apiRequest<void>(`/checklist-items/${todoId}`, { method: 'DELETE' });
      }
    } catch {
      mutateChecklist(() => previousChecklist);
      mutateInventory(() => previousInventory);
      failRow(row.key, 'Could not delete');
      retry();
    }
  }

  function openAddModal() {
    setModalLabel('');
    setModalKind('todo');
    setModalCategory('other');
    setModalError(null);
    setModalVisible(true);
  }

  function closeAddModal() {
    setModalVisible(false);
    setModalLabel('');
    setModalCategory('other');
    setModalError(null);
  }

  async function submitAddItem() {
    const trimmed = modalLabel.trim();
    if (trimmed.length === 0) return;

    setModalSubmitting(true);
    setModalError(null);
    try {
      const scope = currentTripId !== null ? { tripId: currentTripId } : {};
      if (modalKind === 'todo') {
        const created = await apiRequest<ChecklistItem>('/checklist-items', {
          method: 'POST',
          body: { label: trimmed, category: modalCategory, ...scope },
        });
        mutateChecklist((prev) => [...(prev ?? []), created]);
      } else {
        const created = await apiRequest<InventoryItem>('/inventory-items', {
          method: 'POST',
          body: { name: trimmed, category: modalCategory, ...scope },
        });
        mutateInventory((prev) => [...(prev ?? []), created]);
      }
      closeAddModal();
    } catch (error) {
      setModalError(describeError(error));
    } finally {
      setModalSubmitting(false);
    }
  }

  const canSubmitModal = modalLabel.trim().length > 0;
  const doneCount = rows.filter((row) => row.done).length;

  function renderRow(row: ReadyRow) {
    return (
      <View key={row.key} style={styles.checklistRow}>
        <SwipeRow onDelete={() => confirmDelete(row)} testID={row.key}>
          <View style={styles.checklistRowMain}>
            <Checkbox
              checked={row.done}
              onPress={() => toggleDone(row)}
              testID={`checkbox-${row.key}`}
            />
            {row.icon && <Text style={styles.rowIcon}>{row.icon}</Text>}
            {editingKey === row.key ? (
              <TextInput
                style={styles.labelInput}
                value={editingLabel}
                onChangeText={setEditingLabel}
                onBlur={() => commitLabelEdit(row)}
                onSubmitEditing={() => commitLabelEdit(row)}
                autoFocus
                testID={`label-input-${row.key}`}
              />
            ) : (
              <Pressable style={styles.labelPressable} onPress={() => beginLabelEdit(row)}>
                <Text style={row.done ? styles.labelChecked : styles.label}>{row.label}</Text>
              </Pressable>
            )}
            {row.quantity > 1 && <Text style={styles.quantity}>×{row.quantity}</Text>}
            {weatherStatus === 'ready' && weather && row.weather === weather.condition && (
              <View style={styles.todayTag}>
                <Text style={styles.todayTagText}>Today</Text>
              </View>
            )}
          </View>
        </SwipeRow>
        {rowErrors[row.key] && (
          <Text style={styles.rowError} testID={`row-error-${row.key}`}>
            {rowErrors[row.key]}
          </Text>
        )}
      </View>
    );
  }

  return (
    <ScreenContainer
      title="Get ready"
      onRefresh={handleRefresh}
      refreshing={refreshing}
      testID="planner-scroll"
    >
      <TripSwitcher />

      <GuidanceCard id="planner" text="Everything to do and pack for this trip. Tick it off as you go." />

      {weatherStatus === 'ready' && weather && (
        <GlassCard style={styles.weatherStrip}>
          <Text style={styles.weatherStripText}>
            {weatherIcon(weather.condition)}  {Math.round(weather.temperatureCelsius)}°C ·{' '}
            {conditionLabel(weather.condition)}
          </Text>
        </GlassCard>
      )}

      <GlassCard style={styles.checklistCard} tone="hero">
        <View style={styles.checklistHeader}>
          <View>
            <Text style={styles.sectionTitle}>{currentTrip?.name ?? 'All trips'}</Text>
            <Text style={styles.progressText} testID="ready-progress">
              {`${doneCount} of ${rows.length} ready`}
            </Text>
          </View>
          <Pressable style={styles.addPill} onPress={openAddModal} testID="add-item-button">
            <Text style={styles.addPillText}>＋ Add</Text>
          </Pressable>
        </View>

        <View style={styles.checklistSection}>
          <ListState
            status={listStatus}
            emptyMessage="Nothing to get ready yet. Add something, or create a trip to get a starter list."
            errorMessage={checklistError ?? inventoryError ?? undefined}
            onRetry={retry}
            testIDPrefix="checklist"
          />
          {listStatus === 'ready' &&
            SECTIONS.map(({ kind, title }) => {
              const section = rows.filter((row) => row.kind === kind);
              if (section.length === 0) return null;
              return (
                <View key={kind} style={styles.section}>
                  <SectionLabel>{title}</SectionLabel>
                  {section.map(renderRow)}
                </View>
              );
            })}
        </View>
      </GlassCard>

      <Sheet
        visible={modalVisible}
        onClose={closeAddModal}
        title="Add to your list"
        testID="planner-add-sheet"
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
        <View style={styles.categoryGrid}>
          {SECTIONS.map(({ kind, title }) => (
            <Chip
              key={kind}
              label={title}
              selected={modalKind === kind}
              onPress={() => {
                setModalKind(kind);
                setModalCategory('other');
              }}
              testID={`modal-kind-${kind}`}
            />
          ))}
        </View>
        <View style={styles.fieldGroup}>
          <SectionLabel>
            {modalKind === 'todo' ? 'What do you need to do?' : 'What do you need to bring?'}
          </SectionLabel>
          <TextField
            value={modalLabel}
            onChangeText={setModalLabel}
            placeholder={
              modalKind === 'todo' ? 'e.g. Charge laptop overnight' : 'e.g. Laptop charger'
            }
            autoFocus
            testID="modal-label-input"
          />
        </View>
        <View style={styles.fieldGroup}>
          <SectionLabel>Category</SectionLabel>
          <View style={styles.categoryGrid}>
            {CATEGORIES[modalKind].map((cat) => (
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

function weatherIcon(condition: string): string {
  switch (condition) {
    case 'rain':
      return '🌧';
    case 'snow':
      return '❄️';
    case 'extreme-heat':
      return '☀️';
    case 'extreme-cold':
      return '🥶';
    case 'wind':
      return '💨';
    default:
      return '⛅';
  }
}

function conditionLabel(condition: string): string {
  const map: Record<string, string> = {
    rain: 'Rain expected',
    snow: 'Snow expected',
    'extreme-heat': 'Very hot',
    'extreme-cold': 'Very cold',
    wind: 'Windy',
    clear: 'Clear',
  };
  return map[condition] ?? condition;
}

const styles = StyleSheet.create({
  weatherStrip: {
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  weatherStripText: {
    color: colors.textPrimary,
    fontWeight: '600',
    fontSize: 15,
  },
  checklistCard: {
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  checklistHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  progressText: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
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
  checklistSection: {
    gap: spacing.md,
  },
  section: {
    gap: 2,
  },
  checklistRow: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.glassBorder,
  },
  checklistRowMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  label: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: 15,
  },
  labelPressable: {
    flex: 1,
  },
  labelInput: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: 15,
    borderBottomWidth: 1,
    borderBottomColor: colors.accentBorder,
    paddingVertical: 2,
  },
  labelChecked: {
    flex: 1,
    fontSize: 15,
    textDecorationLine: 'line-through',
    color: colors.textTertiary,
  },
  todayTag: {
    backgroundColor: colors.accentSoft,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  todayTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.navIconActive,
  },
  quantity: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  rowIcon: {
    fontSize: 16,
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

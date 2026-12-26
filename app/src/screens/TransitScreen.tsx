import * as Location from 'expo-location';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MapCanvas, {
  MapLine,
  MapPin,
  type Coordinate,
} from '../components/MapCanvas';

import GlassCard from '../components/GlassCard';
import GuidanceCard from '../components/GuidanceCard';
import ListState, { type LoadStatus } from '../components/ListState';
import PlaceSearch, { type Place } from '../components/PlaceSearch';
import ScreenContainer from '../components/ScreenContainer';
import Sheet from '../components/Sheet';
import SwipeRow from '../components/SwipeRow';
import TripSwitcher from '../components/TripSwitcher';
import { Button, SectionLabel, TextField } from '../components/ui';
import { apiRequest, describeError } from '../api';
import { useTripContext } from '../context/TripContext';
import { useCachedResource } from '../hooks/useCachedResource';
import type { Distance, SavedDestination } from '../types/models';
import { cardShadow, colors, radius, spacing } from '../theme';

const DEFAULT_LATITUDE = 28.6139;
const DEFAULT_LONGITUDE = 77.209;

type DistanceStatus = 'idle' | 'loading' | 'ready' | 'error';

async function resolveCoordinates(): Promise<{
  latitude: number;
  longitude: number;
  usedDefault: boolean;
}> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') {
      return {
        latitude: DEFAULT_LATITUDE,
        longitude: DEFAULT_LONGITUDE,
        usedDefault: true,
      };
    }
    const position = await Location.getCurrentPositionAsync();
    return {
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
      usedDefault: false,
    };
  } catch {
    return {
      latitude: DEFAULT_LATITUDE,
      longitude: DEFAULT_LONGITUDE,
      usedDefault: true,
    };
  }
}

export default function TransitScreen() {
  const { currentTripId } = useTripContext();

  const [currentLocation, setCurrentLocation] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [usedDefaultLocation, setUsedDefaultLocation] = useState(false);

  const {
    data: destinationsData,
    status: fetchStatus,
    error: listError,
    refetch: refetchDestinations,
    mutate: mutateDestinations,
  } = useCachedResource<SavedDestination[]>(
    `destinations:${currentTripId ?? 'all'}`,
    currentTripId !== null
      ? `/saved-destinations?tripId=${currentTripId}`
      : '/saved-destinations'
  );
  const destinations = destinationsData ?? [];
  const [rowErrors, setRowErrors] = useState<Record<number, string>>({});

  const [selected, setSelected] = useState<SavedDestination | null>(null);
  const [distance, setDistance] = useState<Distance | null>(null);
  const [distanceStatus, setDistanceStatus] = useState<DistanceStatus>('idle');

  const [pendingLocation, setPendingLocation] = useState<Coordinate | null>(null);
  const [createLabel, setCreateLabel] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSubmitting, setCreateSubmitting] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadLocation() {
      const { latitude, longitude, usedDefault } = await resolveCoordinates();
      if (!cancelled) {
        setCurrentLocation({ latitude, longitude });
        setUsedDefaultLocation(usedDefault);
      }
    }

    loadLocation();

    return () => {
      cancelled = true;
    };
  }, []);

  const listStatus: LoadStatus =
    fetchStatus === 'loading'
      ? 'loading'
      : fetchStatus === 'error'
        ? 'error'
        : destinations.length === 0
          ? 'empty'
          : 'ready';

  useEffect(() => {
    refetchDestinations();
  }, [refetchDestinations]);

  async function selectDestination(destination: SavedDestination) {
    setSelected(destination);
    setDistance(null);
    setDistanceStatus('loading');

    if (!currentLocation) {
      setDistanceStatus('error');
      return;
    }

    try {
      const data = await apiRequest<Distance>(
        `/saved-destinations/${destination.id}/distance`,
        {
          query: {
            lat: currentLocation.latitude,
            lon: currentLocation.longitude,
          },
        }
      );
      setDistance(data);
      setDistanceStatus('ready');
    } catch {
      setDistanceStatus('error');
    }
  }

  function closeCreateModal() {
    setPendingLocation(null);
    setCreateLabel('');
    setCreateError(null);
  }

  /** Pre-fills the create form from a search result, skipping the map tap. */
  function handlePlaceSelected(place: Place) {
    setPendingLocation({ latitude: place.latitude, longitude: place.longitude });
    setCreateLabel(place.name);
    setCreateError(null);
  }

  async function submitCreateDestination() {
    const trimmed = createLabel.trim();
    if (trimmed.length === 0 || !pendingLocation) return;

    setCreateSubmitting(true);
    setCreateError(null);

    try {
      const created = await apiRequest<SavedDestination>('/saved-destinations', {
        method: 'POST',
        body: {
          label: trimmed,
          latitude: pendingLocation.latitude,
          longitude: pendingLocation.longitude,
          ...(currentTripId !== null ? { tripId: currentTripId } : {}),
        },
      });
      mutateDestinations((prev) => [...(prev ?? []), created]);
      closeCreateModal();
    } catch (error) {
      setCreateError(describeError(error));
    } finally {
      setCreateSubmitting(false);
    }
  }

  function confirmDelete(destination: SavedDestination) {
    Alert.alert(
      'Delete destination?',
      `Delete "${destination.label}"? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => performDelete(destination),
        },
      ]
    );
  }

  async function performDelete(destination: SavedDestination) {
    const index = destinations.findIndex((d) => d.id === destination.id);

    setRowErrors((prev) => {
      if (!(destination.id in prev)) return prev;
      const next = { ...prev };
      delete next[destination.id];
      return next;
    });
    mutateDestinations((prev) => (prev ?? []).filter((d) => d.id !== destination.id));
    if (selected?.id === destination.id) {
      setSelected(null);
      setDistance(null);
      setDistanceStatus('idle');
    }

    try {
      await apiRequest<void>(`/saved-destinations/${destination.id}`, {
        method: 'DELETE',
      });
    } catch {
      mutateDestinations((prev) => {
        const next = [...(prev ?? [])];
        next.splice(index, 0, destination);
        return next;
      });
      setRowErrors((prev) => ({
        ...prev,
        [destination.id]: 'Could not delete',
      }));
    }
  }

  const canSubmitCreate = createLabel.trim().length > 0 && !createSubmitting;

  return (
    <ScreenContainer scrollable={false} title="Map & Places" testID="transit-fixed">
      <View style={styles.tripSwitcherWrapper}>
        <TripSwitcher />
      </View>

      <GuidanceCard id="map" text="Save places you go often and see how far away they are." />

      <View style={styles.searchWrapper}>
        <PlaceSearch
          placeholder="Search a place to save"
          near={currentLocation}
          onSelect={handlePlaceSelected}
          testIDPrefix="transit-place-search"
        />
      </View>

      <Text style={styles.mapHint}>
        Can't find it by name? Tap the map to drop a pin.
      </Text>

      <View style={styles.mapCard}>
        <View style={styles.mapSection}>
        {currentLocation ? (
          <MapCanvas
            center={currentLocation}
            testID="transit-map"
            onPress={(coordinate) => {
              setPendingLocation(coordinate);
              setCreateLabel('');
              setCreateError(null);
            }}
          >
            {selected && (
              <>
                <MapLine id="route" from={currentLocation} to={selected} />
                <MapPin
                  id="destination"
                  coordinate={selected}
                  testID="destination-marker"
                />
              </>
            )}
            {pendingLocation && (
              <MapPin
                id="pending"
                coordinate={pendingLocation}
                glyph="➕"
                tone="muted"
                testID="pending-marker"
              />
            )}
          </MapCanvas>
        ) : (
          <ActivityIndicator style={styles.map} />
        )}
        </View>
      </View>
      {usedDefaultLocation && (
        <Text style={styles.note}>Using default location</Text>
      )}

      <GlassCard
        style={[styles.card, listStatus === 'ready' && styles.listCard]}
      >
        <View style={listStatus === 'ready' ? styles.listSection : undefined}>
          <ListState
            status={listStatus}
            emptyMessage="No saved places yet. Search above or tap the map to add your first — StepOut can then alert you when you arrive or leave."
            errorMessage={listError ?? undefined}
            onRetry={refetchDestinations}
            testIDPrefix="destinations"
          />
          {listStatus === 'ready' && destinations.length > 0 && (
            <FlatList
              data={destinations}
              keyExtractor={(item) => String(item.id)}
              renderItem={({ item }) => (
                <View style={styles.destinationRow}>
                  <SwipeRow
                    onDelete={() => confirmDelete(item)}
                    testID={`destination-${item.id}`}
                  >
                    <View style={styles.destinationRowMain}>
                      <Pressable
                        style={styles.destinationLabel}
                        onPress={() => selectDestination(item)}
                      >
                        <Text
                          style={[
                            styles.destinationText,
                            selected?.id === item.id && styles.destinationSelected,
                          ]}
                        >
                          {item.label}
                        </Text>
                      </Pressable>
                    </View>
                  </SwipeRow>
                  {rowErrors[item.id] && (
                    <Text style={styles.rowError} testID={`row-error-${item.id}`}>
                      {rowErrors[item.id]}
                    </Text>
                  )}
                </View>
              )}
            />
          )}
        </View>
      </GlassCard>

      {selected && (
        <GlassCard style={[styles.card, styles.distanceSection]}>
          {distanceStatus === 'loading' && <ActivityIndicator />}
          {distanceStatus === 'ready' && distance && (
            <Text style={styles.distanceText} testID="distance-summary">
              {distance.distanceKm} km · {distance.bearingDegrees}°
            </Text>
          )}
          {distanceStatus === 'error' && (
            <Text style={styles.distanceText} testID="distance-error">
              Could not calculate distance
            </Text>
          )}
        </GlassCard>
      )}

      <Sheet
        visible={pendingLocation !== null}
        onClose={closeCreateModal}
        title="Save this place"
        subtitle={
          pendingLocation
            ? `${pendingLocation.latitude.toFixed(5)}, ${pendingLocation.longitude.toFixed(5)}`
            : undefined
        }
        testID="transit-add-sheet"
        footer={
          <>
            <Button
              label="Cancel"
              variant="secondary"
              onPress={closeCreateModal}
              testID="modal-cancel-button"
              style={styles.footerBtn}
            />
            <Button
              label="Save place"
              onPress={submitCreateDestination}
              disabled={!canSubmitCreate}
              loading={createSubmitting}
              testID="modal-save-button"
              style={styles.footerBtn}
            />
          </>
        }
      >
        <View style={styles.fieldGroup}>
          <SectionLabel>Name this place</SectionLabel>
          <TextField
            value={createLabel}
            onChangeText={setCreateLabel}
            placeholder="e.g. Office"
            autoFocus
            testID="modal-label-input"
          />
        </View>
        {createError && (
          <Text style={styles.rowError} testID="modal-error">
            {createError}
          </Text>
        )}
      </Sheet>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  tripSwitcherWrapper: {
    marginBottom: spacing.sm,
  },
  searchWrapper: {
    marginBottom: spacing.sm,
    zIndex: 10,
  },
  mapHint: {
    color: colors.textOnGradientMuted,
    fontSize: 12,
    marginBottom: spacing.sm,
  },
  card: {
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  // Gives up height on a short screen, so the list card below it is never
  // pushed under the floating nav.
  mapCard: {
    flexBasis: 280,
    flexShrink: 1,
    minHeight: 140,
    borderRadius: radius.card,
    overflow: 'hidden',
    marginBottom: spacing.sm,
    ...cardShadow,
  },
  listCard: {
    flex: 1,
    minHeight: 130,
  },
  mapSection: {
    flex: 1,
  },
  map: {
    flex: 1,
  },
  note: {
    fontSize: 12,
    color: colors.textOnGradientMuted,
    paddingTop: 4,
    marginBottom: spacing.sm,
  },
  listSection: {
    flex: 1,
  },
  destinationRow: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.cardBorder,
  },
  destinationRowMain: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  destinationLabel: {
    flex: 1,
  },
  destinationText: {
    color: colors.textOnGradient,
  },
  destinationSelected: {
    fontWeight: '700',
  },
  distanceText: {
    color: colors.textOnGradient,
    fontWeight: '600',
  },
  deleteButton: {
    color: colors.danger,
    fontWeight: '600',
  },
  rowError: {
    fontSize: 12,
    color: colors.danger,
    marginTop: 4,
  },
  distanceSection: {},
  fieldGroup: { gap: spacing.sm },
  footerBtn: { flex: 1 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: 24,
  },
  modalCard: {
    backgroundColor: colors.card,
    borderRadius: radius.card,
    padding: 16,
    gap: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
  },
  modalCoords: {
    fontSize: 12,
    color: colors.textSecondary,
  },
  modalInput: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.textSecondary,
    paddingHorizontal: 8,
    paddingVertical: 6,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 24,
  },
  modalActionText: {
    fontWeight: '600',
    color: colors.accent,
  },
  modalActionDisabled: {
    color: colors.textSecondary,
  },
});

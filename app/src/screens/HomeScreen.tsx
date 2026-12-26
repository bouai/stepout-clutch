import { useFocusEffect } from '@react-navigation/native';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import GlassCard from '../components/GlassCard';
import GuidanceCard from '../components/GuidanceCard';
import ProgressRing from '../components/ProgressRing';
import ScreenContainer from '../components/ScreenContainer';
import SettingsSheet from '../components/SettingsSheet';
import TripSwitcher from '../components/TripSwitcher';
import { SectionLabel } from '../components/ui';
import { apiRequest } from '../api';
import { useTripContext } from '../context/TripContext';
import { useCachedResource } from '../hooks/useCachedResource';
import type {
  ChecklistItem,
  Distance,
  GeofenceEvent,
  GeofenceTrigger,
  InventoryItem,
  SavedDestination,
  Weather,
} from '../types/models';
import { colors, radius, spacing } from '../theme';
import { buildReadyList } from '../utils/readyList';
import { formatRelativeTime } from '../utils/time';

const DEFAULT_LATITUDE = 28.6139;
const DEFAULT_LONGITUDE = 77.209;
const LOCATION_TIMEOUT_MS = 8000;

/** How many unfinished things Home names before it just counts the rest. */
const MAX_REMAINING_SHOWN = 6;

interface HomeWeather {
  report: Weather;
  usedDefaultLocation: boolean;
}

interface NearestDestination {
  destination: SavedDestination;
  distance: Distance;
}

const CONDITION_COPY: Record<string, string> = {
  rain: 'Rain expected today',
  snow: 'Snow expected today',
  'extreme-heat': 'Extreme heat today',
  'extreme-cold': 'Extreme cold today',
  wind: 'Windy today',
  clear: 'Clear today',
};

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

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

interface LatestAlert {
  event: GeofenceEvent;
  triggerLabel: string;
}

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
    // A cold GPS fix indoors can take tens of seconds; cap the wait and fall
    // back to the default so weather and "up next" never spin indefinitely.
    let timer: ReturnType<typeof setTimeout> | undefined;
    const position = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), LOCATION_TIMEOUT_MS);
      }),
    ]).finally(() => clearTimeout(timer));
    if (!position) {
      return { latitude: DEFAULT_LATITUDE, longitude: DEFAULT_LONGITUDE, usedDefault: true };
    }
    return {
      latitude: position.coords.latitude,
      longitude: position.coords.longitude,
      usedDefault: false,
    };
  } catch {
    return { latitude: DEFAULT_LATITUDE, longitude: DEFAULT_LONGITUDE, usedDefault: true };
  }
}

export default function HomeScreen() {
  const { trips, currentTripId, refreshTrips, maybeResetChecklist } = useTripContext();
  const currentTrip = trips.find((trip) => trip.id === currentTripId) ?? null;
  const [refreshing, setRefreshing] = useState(false);
  const [settingsVisible, setSettingsVisible] = useState(false);

  const scope = currentTripId ?? 'all';
  const tripQuery = currentTripId !== null ? `?tripId=${currentTripId}` : '';
  const tripLatitude = currentTrip?.latitude ?? null;
  const tripLongitude = currentTrip?.longitude ?? null;

  // Only weather (without trip coordinates) and "up next" need the device
  // position. Resolve it lazily and at most once per visit, so the readiness
  // and alert cards load immediately instead of waiting on a GPS fix.
  const device = useRef<ReturnType<typeof resolveCoordinates> | null>(null);
  const getDevice = useCallback(() => (device.current ??= resolveCoordinates()), []);

  const loadWeather = useCallback(async (): Promise<HomeWeather> => {
    const position =
      tripLatitude !== null && tripLongitude !== null
        ? { latitude: tripLatitude, longitude: tripLongitude, usedDefault: false }
        : await getDevice();
    const report = await apiRequest<Weather>('/weather', {
      query: { lat: position.latitude, lon: position.longitude },
    });
    return { report, usedDefaultLocation: position.usedDefault };
  }, [tripLatitude, tripLongitude, getDevice]);

  const loadNearest = useCallback(async (): Promise<NearestDestination | null> => {
    const destinations = await apiRequest<SavedDestination[]>(`/saved-destinations${tripQuery}`);
    if (destinations.length === 0) return null;
    const position = await getDevice();
    const withDistances = await Promise.all(
      destinations.map(async (destination) => ({
        destination,
        distance: await apiRequest<Distance>(`/saved-destinations/${destination.id}/distance`, {
          query: { lat: position.latitude, lon: position.longitude },
        }),
      }))
    );
    return withDistances.sort((a, b) => a.distance.distanceKm - b.distance.distanceKm)[0];
  }, [tripQuery, getDevice]);

  const loadLatestAlert = useCallback(async (): Promise<LatestAlert | null> => {
    const [event] = await apiRequest<GeofenceEvent[]>('/geofence-events', {
      query: { limit: 1, tripId: currentTripId },
    });
    if (!event) return null;
    try {
      const trigger = await apiRequest<GeofenceTrigger>(`/geofence-triggers/${event.triggerId}`);
      return { event, triggerLabel: trigger.label };
    } catch {
      return { event, triggerLabel: 'Unknown location' };
    }
  }, [currentTripId]);

  // Checklist and inventory share their cache keys with Get ready, so a tick
  // there is already here on the way back.
  const checklist = useCachedResource<ChecklistItem[]>(
    `checklist:${scope}`,
    `/checklist-items${tripQuery}`
  );
  const inventory = useCachedResource<InventoryItem[]>(
    `inventory:${scope}`,
    `/inventory-items${tripQuery}`
  );
  const weatherCard = useCachedResource<HomeWeather>(
    `home-weather:${tripLatitude !== null ? `${tripLatitude},${tripLongitude}` : 'device'}`,
    loadWeather
  );
  const nearestCard = useCachedResource<NearestDestination | null>(
    `home-nearest:${scope}`,
    loadNearest
  );
  const alertCard = useCachedResource<LatestAlert | null>(`home-alert:${scope}`, loadLatestAlert);

  const refetchChecklist = checklist.refetch;
  const refetchInventory = inventory.refetch;
  const refreshList = useCallback(async () => {
    // A commute's list starts over each day. Without this, the first look at
    // Home in the morning would still say yesterday's list was done.
    if (currentTripId !== null) await maybeResetChecklist(currentTripId);
    await Promise.all([refetchChecklist(), refetchInventory()]);
  }, [currentTripId, maybeResetChecklist, refetchChecklist, refetchInventory]);

  const refreshAround = async () => {
    device.current = null;
    await Promise.all([weatherCard.refetch(), nearestCard.refetch(), alertCard.refetch()]);
  };
  const latestRefreshAround = useRef(refreshAround);
  useEffect(() => {
    latestRefreshAround.current = refreshAround;
  });

  useFocusEffect(
    useCallback(() => {
      refreshList();
    }, [refreshList])
  );

  // The cards already load themselves on mount and when the trip changes, so
  // this only covers coming back to the tab.
  const visited = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (visited.current) latestRefreshAround.current();
      visited.current = true;
    }, [])
  );

  async function handleRefresh() {
    setRefreshing(true);
    await Promise.all([refreshList(), refreshAround()]);
    setRefreshing(false);
  }

  const weather = weatherCard.data?.report;
  const nearest = nearestCard.data;
  const latestAlert = alertCard.data;

  const rows = buildReadyList(checklist.data ?? [], inventory.data ?? []);
  const doneItems = rows.filter((row) => row.done).length;
  const remaining = rows.filter((row) => !row.done);
  const readyPercent = rows.length > 0 ? Math.round((doneItems / rows.length) * 100) : 0;
  const listFailed = checklist.status === 'error' || inventory.status === 'error';
  const listLoading = checklist.status === 'loading' || inventory.status === 'loading';

  return (
    <ScreenContainer
      title="StepOut"
      onRefresh={handleRefresh}
      refreshing={refreshing}
      testID="home-scroll"
      headerRight={
        <Pressable
          style={styles.settingsButton}
          onPress={() => setSettingsVisible(true)}
          testID="home-settings-button"
          hitSlop={8}
        >
          <Text style={styles.settingsGlyph}>⚙️</Text>
        </Pressable>
      }
    >
      <SettingsSheet
        visible={settingsVisible}
        onClose={() => setSettingsVisible(false)}
        onReset={() => {
          refreshTrips();
          handleRefresh();
        }}
      />

      <Text style={styles.greeting}>
        {greeting()} {weather ? weatherIcon(weather.condition) : '👋'}
      </Text>

      <TripSwitcher />

      <GuidanceCard id="home" text="Your next trip, its weather and how ready you are, at a glance." />

      <GlassCard style={styles.weatherCard} tone="hero">
        {weatherCard.status === 'loading' && <ActivityIndicator color={colors.accent} />}
        {weatherCard.status === 'ready' && weather && (
          <>
            <Text style={styles.weatherPlace}>
              {currentTrip?.name ?? 'Your location'}
            </Text>
            <View style={styles.weatherRow}>
              <View style={styles.weatherTempWrap}>
                <Text style={styles.weatherTemp} testID="home-weather-summary">
                  {Math.round(weather.temperatureCelsius)}°
                </Text>
                <Text style={styles.weatherGlyph}>{weatherIcon(weather.condition)}</Text>
              </View>
              <View style={styles.weatherMeta}>
                {weather.highCelsius != null && weather.lowCelsius != null && (
                  <Text style={styles.weatherMetaText} testID="home-weather-range">
                    H:{Math.round(weather.highCelsius)}° L:{Math.round(weather.lowCelsius)}°
                  </Text>
                )}
                <Text style={styles.weatherMetaText}>
                  {Math.round(weather.windSpeedKmh)} km/h wind
                </Text>
              </View>
            </View>
            <Text style={styles.weatherCondition}>
              {CONDITION_COPY[weather.condition] ?? weather.condition}
            </Text>
            {weatherCard.data?.usedDefaultLocation && (
              <Text style={styles.note}>Using default location</Text>
            )}
          </>
        )}
        {weatherCard.status === 'error' && (
          <Text style={styles.weatherError} testID="home-weather-unavailable">
            {weatherCard.error ?? 'Weather unavailable'}
          </Text>
        )}
      </GlassCard>

      <GlassCard style={styles.readyCard} testID="home-ready" tone="hero">
        {listFailed ? (
          <Text style={styles.rowMuted} testID="home-ready-error">
            Could not load your list. Pull down to try again.
          </Text>
        ) : listLoading ? (
          <ActivityIndicator color={colors.accent} />
        ) : rows.length === 0 ? (
          <View style={styles.readyEmptyWrap}>
            <Text style={styles.readyEmptyTitle} testID="home-ready-empty">
              Nothing to prepare yet
            </Text>
            <Text style={styles.readyEmptyBody}>
              Create a trip and StepOut builds your list and alerts.
            </Text>
          </View>
        ) : (
          <>
            <View style={styles.readyTop}>
              <ProgressRing
                label=""
                completed={doneItems}
                total={rows.length}
                size={92}
                strokeWidth={9}
                centerLabel={`${readyPercent}%`}
                onGlass
                testID="home-ready-ring"
              />
              <View style={styles.readySubs}>
                <Text style={styles.readyHeadline} testID="home-ready-headline">
                  {readyPercent === 100 ? "You're all set 🎉" : 'Ready to go?'}
                </Text>
                <Text style={styles.readySubStat} testID="home-ready-count">
                  {`${doneItems} of ${rows.length} ready`}
                </Text>
              </View>
            </View>
            {remaining.length > 0 && (
              <View style={styles.stillNeed} testID="home-readiness">
                <Text style={styles.stillNeedLabel} testID="home-readiness-summary">
                  Still to go ({remaining.length}):
                </Text>
                <Text style={styles.stillNeedItems} testID="home-readiness-items">
                  {remaining
                    .slice(0, MAX_REMAINING_SHOWN)
                    .map((row) => row.label)
                    .join(', ')}
                  {remaining.length > MAX_REMAINING_SHOWN &&
                    ` +${remaining.length - MAX_REMAINING_SHOWN} more`}
                </Text>
              </View>
            )}
          </>
        )}
      </GlassCard>

      <SectionLabel>Up next</SectionLabel>
      <GlassCard style={styles.rowCard}>
        {nearestCard.status === 'loading' && <ActivityIndicator color={colors.accent} />}
        {nearestCard.status === 'ready' && !nearest && (
          <Text style={styles.rowMuted} testID="home-up-next-empty">
            No saved places yet — add one on the Map tab to get arrival alerts.
          </Text>
        )}
        {nearestCard.status === 'error' && (
          <Text style={styles.rowMuted} testID="home-up-next-error">
            Could not load destinations
          </Text>
        )}
        {nearestCard.status === 'ready' && nearest && (
          <View style={styles.rowContent}>
            <Text style={styles.rowIcon}>📍</Text>
            <View style={styles.rowText}>
              <Text style={styles.rowTitle} testID="home-up-next-summary">
                {nearest.destination.label}
              </Text>
              <Text style={styles.rowSubtitle}>{nearest.distance.distanceKm} km away</Text>
            </View>
            <Text style={styles.rowChevron}>›</Text>
          </View>
        )}
      </GlassCard>

      <SectionLabel>Latest alert</SectionLabel>
      <GlassCard style={styles.rowCard}>
        {alertCard.status === 'loading' && <ActivityIndicator color={colors.accent} />}
        {alertCard.status === 'error' && (
          <Text style={styles.rowMuted} testID="home-latest-alert-error">
            Could not load alerts
          </Text>
        )}
        {alertCard.status === 'ready' && !latestAlert && (
          <Text style={styles.rowMuted} testID="home-latest-alert-empty">
            No alerts yet
          </Text>
        )}
        {alertCard.status === 'ready' && latestAlert && (
          <View style={styles.rowContent}>
            <Text style={styles.rowIcon}>🔔</Text>
            <View style={styles.rowText}>
              <Text style={styles.rowTitle} testID="home-latest-alert-summary">
                {latestAlert.event.direction === 'enter' ? 'Entered' : 'Left'}{' '}
                {latestAlert.triggerLabel}
              </Text>
              <Text style={styles.rowSubtitle}>
                {formatRelativeTime(latestAlert.event.firedAt)}
              </Text>
            </View>
            <Text style={styles.rowChevron}>›</Text>
          </View>
        )}
      </GlassCard>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  settingsButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.chipIdleBg,
    borderWidth: 1,
    borderColor: colors.glassBorder,
  },
  settingsGlyph: {
    fontSize: 17,
  },
  greeting: {
    color: colors.textSecondary,
    fontSize: 16,
    fontWeight: '600',
    marginTop: -spacing.sm,
    marginBottom: spacing.md,
  },
  weatherCard: {
    padding: spacing.lg,
    marginBottom: spacing.md,
  },
  weatherPlace: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  weatherRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginTop: spacing.xs,
  },
  weatherTempWrap: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  weatherTemp: {
    color: colors.textPrimary,
    fontSize: 60,
    fontWeight: '800',
    lineHeight: 64,
    letterSpacing: -2,
  },
  weatherGlyph: {
    fontSize: 30,
    marginTop: 6,
  },
  weatherMeta: {
    alignItems: 'flex-end',
    paddingTop: spacing.md,
    gap: 2,
  },
  weatherMetaText: {
    color: colors.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  weatherCondition: {
    color: colors.textPrimary,
    fontSize: 15,
    fontWeight: '600',
    marginTop: spacing.xs,
  },
  weatherError: {
    color: colors.textPrimary,
    fontSize: 14,
  },
  note: {
    fontSize: 12,
    color: colors.textTertiary,
    marginTop: 4,
  },
  readyCard: {
    padding: spacing.lg,
    marginBottom: spacing.lg,
    gap: spacing.md,
  },
  readyTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.lg,
  },
  readySubs: {
    flex: 1,
    gap: 6,
  },
  readyHeadline: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.textPrimary,
    marginBottom: 2,
  },
  readySubStat: {
    fontSize: 14,
    color: colors.textSecondary,
    fontWeight: '600',
  },
  readyEmptyWrap: {
    gap: 6,
    paddingVertical: spacing.sm,
  },
  readyEmptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.textPrimary,
  },
  readyEmptyBody: {
    fontSize: 14,
    color: colors.textSecondary,
    lineHeight: 20,
  },
  stillNeed: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.glassBorder,
    paddingTop: spacing.md,
    gap: 4,
  },
  stillNeedLabel: {
    color: colors.warn,
    fontWeight: '700',
    fontSize: 14,
  },
  stillNeedItems: {
    color: colors.warn,
    fontWeight: '600',
    fontSize: 14,
    lineHeight: 20,
  },
  rowCard: {
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  rowContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowIcon: {
    fontSize: 20,
  },
  rowText: {
    flex: 1,
  },
  rowChevron: {
    fontSize: 24,
    color: colors.textTertiary,
    fontWeight: '400',
  },
  rowTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.textPrimary,
  },
  rowSubtitle: {
    fontSize: 13,
    color: colors.textSecondary,
    marginTop: 2,
  },
  rowMuted: {
    color: colors.textSecondary,
    lineHeight: 20,
  },
});

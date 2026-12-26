import Svg, { Circle, Path } from 'react-native-svg';

export type NavIconName = 'home' | 'ready' | 'map' | 'live' | 'inventory';

const PATHS: Record<NavIconName, string[]> = {
  home: ['M4 11 12 4l8 7', 'M6 9.5V20h12V9.5', 'M10 20v-5h4v5'],
  ready: ['m4 6.5 1.5 1.5L8 5', 'm4 16.5 1.5 1.5L8 15', 'M12 7h8', 'M12 17h8'],
  map: ['M9 5 3.5 7v12L9 17l6 2 5.5-2V5L15 7 9 5Z', 'M9 5v12', 'M15 7v12'],
  live: ['M12 21s6.5-5.8 6.5-11a6.5 6.5 0 0 0-13 0c0 5.2 6.5 11 6.5 11Z'],
  inventory: [
    'M6 10a6 6 0 0 1 12 0v10H6V10Z',
    'M9.5 4.6V3.5a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1v1.1',
    'M9 14h6v6H9z',
  ],
};

/**
 * Line icons for the tab bar, drawn rather than typed.
 *
 * Emoji carry their own colours, so they ignore the active tint, render
 * differently on every Android skin, and the map glyph vanished on the dark
 * bar. SVG is already in the dev client (ProgressRing uses it), so this needs
 * no native rebuild.
 */
export default function NavIcon({ name, color }: { name: NavIconName; color: string }) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" testID={`nav-icon-${name}`}>
      {PATHS[name].map((d) => (
        <Path
          key={d}
          d={d}
          stroke={color}
          strokeWidth={1.9}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      ))}
      {name === 'live' && (
        <Circle cx={12} cy={10} r={2.3} stroke={color} strokeWidth={1.9} fill="none" />
      )}
    </Svg>
  );
}

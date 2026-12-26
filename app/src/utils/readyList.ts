import type { ChecklistItem, InventoryItem, WeatherCondition } from '../types/models';
import { itemIcon } from './itemIcon';

/** One line on the "Get ready" list, whichever kind of record is behind it. */
export interface ReadyRow {
  /** Unique across both kinds, whose ids overlap. */
  key: string;
  kind: 'todo' | 'pack';
  id: number;
  label: string;
  done: boolean;
  icon: string | null;
  quantity: number;
  /** Set when this row is only on the list because of a forecast. */
  weather: WeatherCondition | null;
}

/** The to-do a packed item stands in for, e.g. "Pack an umbrella" for Umbrella. */
export function weatherTodoFor(
  item: InventoryItem,
  checklist: ChecklistItem[]
): ChecklistItem | undefined {
  return checklist.find((todo) => todo.isWeatherTriggered && todo.inventoryItemId === item.id);
}

/**
 * Merges a trip's to-dos and packed items into the one list the app shows.
 *
 * Shared by Home and Get ready so both always count the same things.
 */
export function buildReadyList(
  checklist: ChecklistItem[],
  inventory: InventoryItem[]
): ReadyRow[] {
  const packed = new Set(inventory.map((item) => item.id));

  const todos = checklist
    .filter(
      (todo) =>
        !(
          todo.isWeatherTriggered &&
          todo.inventoryItemId != null &&
          packed.has(todo.inventoryItemId)
        )
    )
    .map((todo): ReadyRow => ({
      key: `todo-${todo.id}`,
      kind: 'todo',
      id: todo.id,
      label: todo.label,
      done: todo.isChecked,
      icon: null,
      quantity: 1,
      weather: todo.weatherCondition ?? null,
    }));

  const items = inventory.map((item): ReadyRow => ({
    key: `pack-${item.id}`,
    kind: 'pack',
    id: item.id,
    label: item.name,
    done: item.isPacked,
    icon: itemIcon(item.name, item.category),
    quantity: item.quantity,
    weather: weatherTodoFor(item, checklist)?.weatherCondition ?? null,
  }));

  return [...todos, ...items];
}

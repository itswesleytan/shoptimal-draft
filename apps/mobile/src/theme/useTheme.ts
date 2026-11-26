import { useColorScheme } from 'react-native';

import { colors, type Palette } from './tokens';

export function usePalette(): Palette {
  return colors[useColorScheme() === 'dark' ? 'dark' : 'light'];
}

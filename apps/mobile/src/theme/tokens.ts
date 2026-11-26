/**
 * Design tokens. Accessibility is a requirement here, not polish (R8, R10):
 * WCAG 2.2 AA contrast, large touch targets, and layouts that survive the largest system text.
 */
export const touchTarget = {
  /** Primary in-store buttons are far above the 24pt WCAG minimum for one-thumb use while walking. */
  primaryMinHeight: 72,
  minSize: 48,
} as const;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

export const fontSize = { body: 18, label: 20, title: 28, hero: 40 } as const;

export const colors = {
  light: {
    background: '#FFFFFF',
    text: '#111111',
    muted: '#4A4A4A',
    primary: '#0B5FFF',
    onPrimary: '#FFFFFF',
    secondary: '#E8EEF9',
    onSecondary: '#0B2A66',
    warning: '#8A4B00',
    border: '#C9CED6',
  },
  dark: {
    background: '#0E0F11',
    text: '#F4F5F7',
    muted: '#B8BCC4',
    primary: '#6EA2FF',
    onPrimary: '#0E0F11',
    secondary: '#1F2733',
    onSecondary: '#DCE6F7',
    warning: '#FFB85C',
    border: '#3A404A',
  },
} as const;

export type ColorScheme = keyof typeof colors;
export type Palette = { [K in keyof (typeof colors)['light']]: string };

import { Text as RNText, type TextProps } from 'react-native';

import { fontSize } from '@/theme/tokens';
import { usePalette } from '@/theme/useTheme';

type Variant = 'hero' | 'title' | 'body' | 'muted' | 'warning';

/** Text that follows the system text size (never disable font scaling: R10). */
export function Text({ variant = 'body', style, ...rest }: TextProps & { variant?: Variant }) {
  const p = usePalette();
  const v = {
    hero: { fontSize: fontSize.hero, fontWeight: '800' as const, color: p.text },
    title: { fontSize: fontSize.title, fontWeight: '700' as const, color: p.text },
    body: { fontSize: fontSize.body, color: p.text },
    muted: { fontSize: fontSize.body, color: p.muted },
    warning: { fontSize: fontSize.body, fontWeight: '600' as const, color: p.warning },
  }[variant];
  return (
    <RNText
      accessibilityRole={variant === 'hero' || variant === 'title' ? 'header' : undefined}
      style={[v, style]}
      {...rest}
    />
  );
}

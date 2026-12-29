/** Small conversions shared by the DOCX serializers and style builders. */

import { AlignmentType } from 'docx';
import type { RenderAlignment } from '@seamdoc/renderer';

export const ALIGNMENT: Record<
  RenderAlignment,
  (typeof AlignmentType)[keyof typeof AlignmentType]
> = {
  left: AlignmentType.LEFT,
  center: AlignmentType.CENTER,
  right: AlignmentType.RIGHT,
  justify: AlignmentType.JUSTIFIED,
};

/** Converts a `#rrggbb` color to the bare uppercase form Word expects. */
export function toColor(hex: string): string {
  return hex.replace('#', '').toUpperCase();
}

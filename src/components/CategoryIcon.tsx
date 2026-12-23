import { Landmark, MapPin, Mountain, Trees, Waves } from 'lucide-react';
import type { Category } from '../types';

interface CategoryIconProps {
  category: Category;
  size?: number;
  strokeWidth?: number;
}

export function CategoryIcon({ category, size = 18, strokeWidth = 1.9 }: CategoryIconProps) {
  switch (category) {
    case 'mountain':
      return <Mountain size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'lake':
      return <Waves size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'town':
      return <Landmark size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
    case 'nature':
      return <Trees size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
    default:
      return <MapPin size={size} strokeWidth={strokeWidth} aria-hidden="true" />;
  }
}

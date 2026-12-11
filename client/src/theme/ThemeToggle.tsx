import { Moon, Sun } from 'lucide-react';
import { useTheme } from './theme';

interface Props {
  /** compact = ปุ่มไอคอนอย่างเดียว, pill = ปุ่มมีข้อความ */
  variant?: 'compact' | 'pill';
  className?: string;
}

export function ThemeToggle({ variant = 'compact', className = '' }: Props) {
  const { theme, toggleTheme } = useTheme();
  const isLight = theme === 'light';
  const label = isLight ? 'เปลี่ยนเป็นธีมมืด' : 'เปลี่ยนเป็นธีมสว่าง';
  const Icon = isLight ? Moon : Sun;

  if (variant === 'pill') {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={label}
        title={label}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/80 border border-slate-800 text-xs text-slate-300 hover:text-orange-400 hover:border-orange-500/40 transition-colors cursor-pointer ${className}`}
      >
        <Icon className="w-3.5 h-3.5" />
        <span className="hidden sm:inline">{isLight ? 'ธีมมืด' : 'ธีมสว่าง'}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={`p-2 rounded-xl text-slate-400 hover:text-orange-400 hover:bg-orange-500/10 transition-colors cursor-pointer shrink-0 ${className}`}
    >
      <Icon className="w-4 h-4" />
    </button>
  );
}

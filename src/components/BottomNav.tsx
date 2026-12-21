import {
  Building2,
  CalendarCheck2,
  CalendarRange,
  ShieldCheck,
  TrendingUp,
  UserRound,
} from 'lucide-react';
import type { AppTab, UserRole } from '../types/auth';

interface BottomNavProps {
  role: UserRole;
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  hidden?: boolean;
}

interface NavItem {
  id: AppTab;
  label: string;
  icon: typeof CalendarCheck2;
}

const BOOKING_MANAGER_TABS: NavItem[] = [
  { id: 'bookings', label: 'Bookings', icon: CalendarCheck2 },
  { id: 'availability', label: 'Availability', icon: CalendarRange },
  { id: 'properties', label: 'Properties', icon: Building2 },
  { id: 'profile', label: 'Profile', icon: UserRound },
];

const CEO_TABS: NavItem[] = [
  { id: 'bookings', label: 'Bookings', icon: CalendarCheck2 },
  { id: 'availability', label: 'Availability', icon: CalendarRange },
  { id: 'properties', label: 'Properties', icon: Building2 },
  { id: 'owner_amounts', label: 'Owners', icon: ShieldCheck },
  { id: 'insights', label: 'Insights', icon: TrendingUp },
  { id: 'profile', label: 'Profile', icon: UserRound },
];

export function BottomNav({
  role,
  activeTab,
  onSelectTab,
  hidden = false,
}: BottomNavProps) {
  const tabs = role === 'ceo' ? CEO_TABS : BOOKING_MANAGER_TABS;
  const isCompact = tabs.length > 5;
  const activeIndex = Math.max(
    0,
    tabs.findIndex((t) => t.id === activeTab)
  );

  return (
    <nav
      className="ops-bottom-nav md:hidden"
      aria-label="Primary navigation"
      aria-hidden={hidden || undefined}
      style={hidden ? { display: 'none' } : undefined}
    >
      <div className="ops-bottom-nav-inner relative">
        {/* Sliding Vivid Lime active indicator */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 flex justify-center transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            width: `${100 / tabs.length}%`,
            transform: `translateX(${activeIndex * 100}%)`,
          }}
        >
          <span
            className="h-[3px] w-8 rounded-b-full"
            style={{ backgroundColor: 'var(--color-vivid-lime)' }}
          />
        </div>

        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectTab(tab.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex flex-1 min-w-0 flex-col items-center justify-center gap-1 border-0 bg-transparent py-1.5 cursor-pointer transition-[color,opacity,transform] duration-150 active:scale-95 ${
                isCompact ? 'px-1' : 'px-2'
              }`}
              style={{
                color: isActive ? 'var(--color-vivid-lime)' : 'var(--color-bone)',
                opacity: isActive ? 1 : 0.65,
              }}
            >
              <Icon
                size={20}
                strokeWidth={isActive ? 2.1 : 1.75}
                className="transition-transform duration-150"
                style={{ transform: isActive ? 'translateY(-1px)' : 'translateY(0)' }}
                aria-hidden="true"
              />
              <span
                className={
                  isCompact
                    ? 'text-[10.5px] leading-tight tracking-tight whitespace-nowrap'
                    : 'text-[11px] leading-tight tracking-tight'
                }
                style={{ fontWeight: isActive ? 600 : 500 }}
              >
                {tab.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}

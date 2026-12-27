import { useEffect, useState } from 'react';
import {
  Bell,
  Building2,
  CalendarCheck2,
  CalendarRange,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import { useIsDesktop } from '../lib/mediaQuery';
import type { AppTab, UserProfile } from '../types/auth';

interface SideNavProps {
  profile: UserProfile;
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  unreadCount?: number;
  onOpenNotifications?: () => void;
}

interface NavItem {
  id: AppTab;
  label: string;
  icon: typeof CalendarCheck2;
}

const CORE_NAV_ITEMS: NavItem[] = [
  { id: 'bookings', label: 'Bookings', icon: CalendarCheck2 },
  { id: 'availability', label: 'Availability', icon: CalendarRange },
  { id: 'properties', label: 'Properties', icon: Building2 },
];

const CEO_NAV_ITEMS: NavItem[] = [
  { id: 'owner_amounts', label: 'Owners', icon: ShieldCheck },
  { id: 'insights', label: 'Insights', icon: TrendingUp },
];

const SIDEBAR_STORAGE_KEY = 'farmstay_ops_sidebar_collapsed';

function getInitials(name: string | null | undefined): string {
  const cleaned = (name ?? '').trim();
  if (!cleaned) return 'OP';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

export function SideNav({
  profile,
  activeTab,
  onSelectTab,
  unreadCount = 0,
  onOpenNotifications,
}: SideNavProps) {
  const isDesktop = useIsDesktop();
  const [desktopPreference, setDesktopPreference] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [tabletExpanded, setTabletExpanded] = useState(false);

  // Reset transient tablet expansion when moving to desktop
  useEffect(() => {
    if (isDesktop) {
      setTabletExpanded(false);
    }
  }, [isDesktop]);

  const collapsed = isDesktop ? desktopPreference : !tabletExpanded;

  function handleToggleCollapse() {
    if (isDesktop) {
      setDesktopPreference((prev) => {
        const next = !prev;
        try {
          window.localStorage.setItem(SIDEBAR_STORAGE_KEY, String(next));
        } catch {
          // Ignore storage quota / privacy mode errors
        }
        return next;
      });
    } else {
      setTabletExpanded((prev) => !prev);
    }
  }

  const isCeo = profile.role === 'ceo';
  const isProfileActive = activeTab === 'profile';
  const initials = getInitials(profile.full_name);
  const displayName = profile.full_name?.trim() || 'Operations Team';
  const roleLabel = isCeo ? 'CEO' : 'Booking Manager';

  function renderNavItem(item: NavItem) {
    const Icon = item.icon;
    const isActive = activeTab === item.id;

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => onSelectTab(item.id)}
        aria-current={isActive ? 'page' : undefined}
        title={collapsed ? item.label : undefined}
        className={`ops-pressable group flex w-full items-center rounded-full border text-left cursor-pointer transition-colors duration-150 ${
          collapsed
            ? 'h-11 justify-center px-0'
            : 'h-11 gap-3 px-3.5'
        }`}
        style={{
          borderRadius: 'var(--radius-pill)',
          backgroundColor: isActive
            ? 'var(--color-forest-ink)'
            : 'transparent',
          borderColor: isActive ? 'var(--color-forest-ink)' : 'transparent',
          color: isActive ? 'var(--color-bone)' : 'var(--color-charcoal)',
        }}
        onMouseEnter={(e) => {
          if (!isActive) {
            e.currentTarget.style.backgroundColor = 'var(--color-white)';
            e.currentTarget.style.borderColor = 'var(--color-moss)';
          }
        }}
        onMouseLeave={(e) => {
          if (!isActive) {
            e.currentTarget.style.backgroundColor = 'transparent';
            e.currentTarget.style.borderColor = 'transparent';
          }
        }}
      >
        <Icon
          size={19}
          strokeWidth={isActive ? 2.1 : 1.75}
          className="shrink-0"
          style={{
            color: isActive
              ? 'var(--color-vivid-lime)'
              : 'var(--color-forest-ink)',
          }}
          aria-hidden="true"
        />
        {!collapsed && (
          <span
            className="truncate text-[14px] tracking-[-0.005em]"
            style={{ fontWeight: isActive ? 600 : 500 }}
          >
            {item.label}
          </span>
        )}
      </button>
    );
  }

  return (
    <aside
      aria-label="Primary navigation"
      className="hidden md:flex shrink-0 flex-col justify-between py-2 select-none transition-[width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={{
        width: collapsed
          ? 'var(--sidebar-width-collapsed)'
          : 'var(--sidebar-width-expanded)',
      }}
    >
      {/* Top: Brand + Collapse Control + Navigation */}
      <div className="flex flex-col gap-5 min-h-0">
        {/* Brand Header */}
        <div
          className={`flex items-center ${
            collapsed ? 'flex-col gap-2.5 px-1' : 'justify-between gap-2 px-2'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
              style={{
                backgroundColor: 'var(--color-forest-ink)',
                color: 'var(--color-vivid-lime)',
              }}
              aria-hidden="true"
            >
              <span
                className="text-[18px] leading-none"
                style={{ fontFamily: 'var(--font-display)', fontWeight: 500 }}
              >
                N
              </span>
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <div
                  className="truncate text-[22px] leading-none tracking-[-0.012em]"
                  style={{
                    fontFamily: 'var(--font-display)',
                    fontWeight: 400,
                    color: 'var(--color-charcoal)',
                  }}
                >
                  Nauf Ops
                </div>
                <div
                  className="mt-0.5 truncate text-[11px] font-medium"
                  style={{ color: 'var(--color-graphite)' }}
                >
                  Farmstay Workspace
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="ops-pressable flex h-8 w-8 shrink-0 items-center justify-center rounded-full border cursor-pointer"
            style={{
              backgroundColor: 'var(--color-white)',
              borderColor: 'var(--color-moss)',
              color: 'var(--color-graphite)',
            }}
          >
            {collapsed ? (
              <PanelLeftOpen size={15} strokeWidth={1.9} aria-hidden="true" />
            ) : (
              <PanelLeftClose size={15} strokeWidth={1.9} aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="flex flex-col gap-1 px-1" aria-label="Workspace sections">
          {onOpenNotifications && (
            <button
              type="button"
              onClick={onOpenNotifications}
              title={collapsed ? `Notifications (${unreadCount})` : undefined}
              className={`ops-pressable relative mb-1 flex w-full items-center rounded-full border text-left cursor-pointer transition-colors duration-150 ${
                collapsed ? 'h-11 justify-center px-0' : 'h-11 justify-between gap-2 px-3.5'
              }`}
              style={{
                borderRadius: 'var(--radius-pill)',
                backgroundColor: unreadCount > 0 ? 'var(--color-sage)' : 'var(--color-white)',
                borderColor: unreadCount > 0 ? 'var(--color-forest-ink)' : 'var(--color-moss)',
                color: 'var(--color-forest-ink)',
              }}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Bell size={18} strokeWidth={2} className="shrink-0" aria-hidden="true" />
                {!collapsed && (
                  <span className="truncate text-[14px] font-semibold">Alerts</span>
                )}
              </span>
              {unreadCount > 0 && (
                <span
                  className={
                    collapsed
                      ? 'ops-tabular absolute top-1.5 right-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-bold'
                      : 'ops-tabular flex h-5 min-w-[20px] items-center justify-center rounded-full px-1.5 text-[11px] font-bold'
                  }
                  style={{
                    backgroundColor: 'var(--color-forest-ink)',
                    color: 'var(--color-vivid-lime)',
                  }}
                >
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>
          )}
          {CORE_NAV_ITEMS.map(renderNavItem)}

          {isCeo && (
            <>
              <div
                className={`my-2 flex items-center gap-2 ${
                  collapsed ? 'px-2' : 'px-3'
                }`}
              >
                <span
                  className="h-px flex-1"
                  style={{ backgroundColor: 'var(--color-moss)' }}
                  aria-hidden="true"
                />
                {!collapsed && (
                  <span
                    className="text-[10px] font-semibold uppercase tracking-[0.08em]"
                    style={{ color: 'var(--color-graphite)', opacity: 0.75 }}
                  >
                    CEO
                  </span>
                )}
                <span
                  className="h-px flex-1"
                  style={{ backgroundColor: 'var(--color-moss)' }}
                  aria-hidden="true"
                />
              </div>
              {CEO_NAV_ITEMS.map(renderNavItem)}
            </>
          )}
        </nav>
      </div>

      {/* Bottom: User Profile Card (matches reference bottom-left user pill) */}
      <div className="px-1 pt-4">
        <button
          type="button"
          onClick={() => onSelectTab('profile')}
          aria-current={isProfileActive ? 'page' : undefined}
          title={collapsed ? `${displayName} (${roleLabel})` : undefined}
          className={`ops-pressable flex w-full items-center rounded-[18px] border text-left cursor-pointer transition-colors duration-150 ${
            collapsed ? 'justify-center p-2' : 'justify-between gap-2.5 p-2.5'
          }`}
          style={{
            backgroundColor: isProfileActive
              ? 'var(--color-forest-ink)'
              : 'var(--color-white)',
            borderColor: isProfileActive
              ? 'var(--color-forest-ink)'
              : 'var(--color-moss)',
            color: isProfileActive
              ? 'var(--color-bone)'
              : 'var(--color-charcoal)',
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="ops-tabular flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold"
              style={{
                backgroundColor: isProfileActive
                  ? 'rgba(232, 254, 133, 0.16)'
                  : 'var(--color-forest-ink)',
                color: 'var(--color-vivid-lime)',
                border: isProfileActive
                  ? '1px solid rgba(232, 254, 133, 0.4)'
                  : 'none',
              }}
            >
              {initials}
            </span>

            {!collapsed && (
              <div className="min-w-0">
                <div
                  className="truncate text-[13px] font-semibold leading-tight"
                  style={{
                    color: isProfileActive
                      ? 'var(--color-bone)'
                      : 'var(--color-charcoal)',
                  }}
                >
                  {displayName}
                </div>
                <div
                  className="mt-0.5 truncate text-[11px] font-medium leading-tight"
                  style={{
                    color: isProfileActive
                      ? 'var(--color-vivid-lime)'
                      : 'var(--color-graphite)',
                  }}
                >
                  {roleLabel}
                </div>
              </div>
            )}
          </div>

          {!collapsed && (
            <ChevronRight
              size={15}
              strokeWidth={1.9}
              className="shrink-0"
              style={{
                color: isProfileActive
                  ? 'var(--color-bone)'
                  : 'var(--color-graphite)',
              }}
              aria-hidden="true"
            />
          )}
        </button>
      </div>
    </aside>
  );
}

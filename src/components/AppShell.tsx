import { useEffect, useState } from 'react';
import { BottomNav } from './BottomNav';
import { ToastProvider } from '../lib/toast';
import { AnalyticsPage } from '../pages/AnalyticsPage';
import { AvailabilityPage } from '../pages/AvailabilityPage';
import { BookingsPage } from '../pages/BookingsPage';
import { OwnerAmountsPage } from '../pages/OwnerAmountsPage';
import { ProfilePage } from '../pages/ProfilePage';
import { PropertiesPage } from '../pages/PropertiesPage';
import type { AppTab, UserProfile } from '../types/auth';

interface AppShellProps {
  profile: UserProfile;
}

export function AppShell({ profile }: AppShellProps) {
  const [activeTab, setActiveTab] = useState<AppTab>('bookings');

  // Strictly block owner_amounts and insights if user is not CEO
  useEffect(() => {
    if (
      profile.role !== 'ceo' &&
      (activeTab === 'owner_amounts' || activeTab === 'insights')
    ) {
      setActiveTab('bookings');
    }
  }, [profile.role, activeTab]);

  function handleSelectTab(nextTab: AppTab) {
    if (
      (nextTab === 'owner_amounts' || nextTab === 'insights') &&
      profile.role !== 'ceo'
    ) {
      return;
    }
    setActiveTab(nextTab);
  }

  return (
    <ToastProvider>
      <div
        className="min-h-dvh"
        style={{ backgroundColor: 'var(--color-bone)' }}
      >
        <main className="ops-app-main">
          <div key={activeTab} className="ops-animate-page-in">
            {activeTab === 'bookings' && <BookingsPage role={profile.role} />}
            {activeTab === 'availability' && <AvailabilityPage />}
            {activeTab === 'properties' && <PropertiesPage />}
            {activeTab === 'owner_amounts' && (
              <OwnerAmountsPage role={profile.role} />
            )}
            {activeTab === 'insights' && <AnalyticsPage role={profile.role} />}
            {activeTab === 'profile' && <ProfilePage />}
          </div>
        </main>

        <BottomNav
          role={profile.role}
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
        />
      </div>
    </ToastProvider>
  );
}

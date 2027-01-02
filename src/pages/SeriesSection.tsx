/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * The Formula E and GT3 (GT World Challenge Europe) pages. Neither series publishes the lap-by-lap timing that the
 * F1 and MotoGP pages build their telemetry, replays and grid pages from, so these pages have three tabs: the
 * championship standings, a race results page in place of telemetry, and the race calendar.
 */

import React, { useEffect, useState } from 'react';
import { NavigationTab, ThemeMode } from '../types';
import { TopAppBar } from '../components/TopAppBar';
import { SideNavBar } from '../components/SideNavBar';
import { BottomNavBar } from '../components/BottomNavBar';
import { StandingsScreen } from '../components/StandingsScreen';
import { ResultsScreen } from '../components/ResultsScreen';
import { SeriesResultsScreen } from '../components/SeriesResultsScreen';
import { SettingsModal, SupportModal } from '../components/SettingsModal';
import type { SeriesSport } from '../data/seriesData';

const TABS: NavigationTab[] = ['standings', 'live', 'results'];

export default function SeriesSection({ sport }: { sport: SeriesSport }) {
  const [currentTab, setCurrentTab] = useState<NavigationTab>('standings');
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isSupportOpen, setIsSupportOpen] = useState<boolean>(false);

  // Same theme setting as the other sport pages.
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('f1_theme');
    return saved === 'light' || saved === 'dark' ? saved : 'dark';
  });
  const toggleTheme = () => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));

  useEffect(() => {
    localStorage.setItem('f1_theme', theme);
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      document.body.classList.remove('bg-[#F4F4F6]', 'text-[#111115]');
      document.body.classList.add('bg-[#0A0A0C]', 'text-[#F3F4F6]');
    } else {
      document.documentElement.classList.remove('dark');
      document.body.classList.remove('bg-[#0A0A0C]', 'text-[#F3F4F6]');
      document.body.classList.add('bg-[#F4F4F6]', 'text-[#111115]');
    }
  }, [theme]);

  // A different series starts again on its standings.
  useEffect(() => setCurrentTab('standings'), [sport]);

  // Keyboard shortcuts: 1 results, 2 calendar, 3 standings (as on the other pages), D theme, Escape closes pop-ups.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === '1') setCurrentTab('live');
      if (e.key === '2') setCurrentTab('results');
      if (e.key === '3') setCurrentTab('standings');
      if (e.key.toLowerCase() === 'd') toggleTheme();
      if (e.key === 'Escape') {
        setIsSettingsOpen(false);
        setIsSupportOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div
      className={`min-h-screen flex flex-col antialiased transition-colors duration-200 ${
        theme === 'dark'
          ? 'bg-[#0A0A0C] text-[#F3F4F6] selection:bg-[#E10600] selection:text-white'
          : 'bg-[#F4F4F6] text-[#111115] selection:bg-[#E10600] selection:text-white'
      }`}
    >
      <TopAppBar
        sport={sport}
        currentTab={currentTab}
        onTabChange={setCurrentTab}
        onOpenLiveModal={() => setCurrentTab('results')}
        onOpenWeather={() => undefined}
        theme={theme}
        onToggleTheme={toggleTheme}
      />

      <div className="flex flex-1 flex-col lg:flex-row">
        <SideNavBar
          sport={sport}
          tabs={TABS}
          currentTab={currentTab}
          onTabChange={setCurrentTab}
          onOpenLiveModal={() => setCurrentTab('live')}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onOpenSupport={() => setIsSupportOpen(true)}
          theme={theme}
          onToggleTheme={toggleTheme}
        />

        <main className="flex-1 lg:ml-64 p-4 md:p-8 pt-6 pb-24 lg:pb-12 min-h-[calc(100vh-65px)]">
          {currentTab === 'standings' && (
            <StandingsScreen
              key={sport}
              sport={sport}
              onSelectDriver={() => undefined}
              onOpenLiveModal={() => setCurrentTab('results')}
              theme={theme}
            />
          )}
          {currentTab === 'live' && <SeriesResultsScreen sport={sport} theme={theme} />}
          {currentTab === 'results' && (
            <ResultsScreen key={sport} sport={sport} onOpenLiveModal={() => undefined} theme={theme} />
          )}
        </main>
      </div>

      <BottomNavBar currentTab={currentTab} onTabChange={setCurrentTab} theme={theme} tabs={TABS} resultsOnly />

      <SettingsModal isOpen={isSettingsOpen} onClose={() => setIsSettingsOpen(false)} theme={theme} onToggleTheme={toggleTheme} />
      <SupportModal isOpen={isSupportOpen} onClose={() => setIsSupportOpen(false)} theme={theme} />
    </div>
  );
}

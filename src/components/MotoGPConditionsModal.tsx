/**
 * MotoGP's weather button: the real track conditions of a race weekend, as MotoGP published them for the race
 * and the sprint (stored by ml/src/motogp/fetch_results.py). Opens on the latest race held; any finished round
 * of 2025-26 can be picked.
 */

import React, { useEffect, useState } from 'react';
import type { ThemeMode } from '../types';
import {
  MOTOGP_CALENDAR_SEASONS,
  loadMotoGPCalendar,
  loadMotoGPRaceResult,
  type MotoGPConditions,
  type MotoGPEvent,
  type MotoGPRaceResult,
} from '../data/motogpData';

interface MotoGPConditionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  theme?: ThemeMode;
}

const fmt = (v: number | null | undefined, unit: string) => (v == null ? '—' : `${Math.round(v)}${unit}`);

export const MotoGPConditionsModal: React.FC<MotoGPConditionsModalProps> = ({ isOpen, onClose, theme = 'dark' }) => {
  const isDark = theme === 'dark';
  const [year, setYear] = useState<number>(MOTOGP_CALENDAR_SEASONS[0]);
  const [events, setEvents] = useState<MotoGPEvent[]>([]);
  const [round, setRound] = useState<number | null>(null);
  const [result, setResult] = useState<MotoGPRaceResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let live = true;
    loadMotoGPCalendar(year)
      .then((evs) => {
        if (!live) return;
        const done = evs.filter((e) => e.status === 'finished');
        setEvents(done);
        setRound((r) => (r != null && done.some((e) => e.round === r) ? r : done.length ? done[done.length - 1].round : null));
      })
      .catch((e) => live && setError(String(e.message ?? e)));
    return () => {
      live = false;
    };
  }, [isOpen, year]);

  useEffect(() => {
    if (!isOpen || round == null) return;
    let live = true;
    setError(null);
    loadMotoGPRaceResult(year, round)
      .then((r) => live && setResult(r))
      .catch((e) => live && setError(String(e.message ?? e)));
    return () => {
      live = false;
    };
  }, [isOpen, year, round]);

  if (!isOpen) return null;

  const tile = `p-4 rounded border text-center ${isDark ? 'bg-[#15151C] border-[#22222A]' : 'bg-[#F4F4F8] border-[#E2E2E8]'}`;
  const select = `font-f1-sans text-[11px] uppercase tracking-[0.12em] font-black px-3 py-2 rounded border outline-none ${
    isDark ? 'bg-[#121217] border-[#2A2A36] text-white' : 'bg-[#FFFFFF] border-[#D4D4DC] text-[#111115]'
  }`;

  const Session: React.FC<{ label: string; c: MotoGPConditions | null | undefined }> = ({ label, c }) => (
    <div className="flex flex-col gap-3">
      <div className="flex justify-between items-baseline">
        <span className="font-f1-sans text-[11px] uppercase tracking-[0.2em] font-black text-[#E10600]">{label}</span>
        {c && (
          <span className={`font-mono-f1 text-[11px] font-bold ${c.track === 'Wet' ? 'text-[#3B82F6]' : 'text-[#00D2BE]'}`}>
            {c.track.toUpperCase()} TRACK{c.weather ? ` · ${c.weather.toUpperCase()}` : ''}
          </span>
        )}
      </div>
      {c ? (
        <div className="grid grid-cols-3 gap-3">
          <div className={tile}>
            <div className="font-f1-sans text-[10px] uppercase font-bold text-[#888899]">Track Temp</div>
            <div className="font-mono-f1 text-2xl font-black text-[#E10600]">{fmt(c.trackC, '°C')}</div>
          </div>
          <div className={tile}>
            <div className="font-f1-sans text-[10px] uppercase font-bold text-[#888899]">Air Temp</div>
            <div className="font-mono-f1 text-2xl font-black">{fmt(c.airC, '°C')}</div>
          </div>
          <div className={tile}>
            <div className="font-f1-sans text-[10px] uppercase font-bold text-[#888899]">Humidity</div>
            <div className="font-mono-f1 text-2xl font-black">{fmt(c.humidityPct, '%')}</div>
          </div>
        </div>
      ) : (
        <p className="font-mono-f1 text-xs text-[#888899]">No reading published for this session.</p>
      )}
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-black/80 backdrop-blur-md animate-fadeIn"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-lg rounded-lg border overflow-hidden shadow-2xl flex flex-col transition-colors ${
          isDark ? 'bg-[#0E0E12] border-[#2A2A36] text-white' : 'bg-[#FFFFFF] border-[#D4D4DC] text-[#111115]'
        }`}
      >
        <div className="h-1.5 w-full bg-gradient-to-r from-[#E10600] via-[#FF2A1A] to-[#990000]"></div>

        <div
          className={`flex justify-between items-center px-6 py-4 border-b ${
            isDark ? 'border-[#22222A] bg-[#14141A]' : 'border-[#E2E2E8] bg-[#F4F4F8]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="material-symbols-outlined text-[#E10600]">wb_sunny</span>
            <h3 className="font-f1-title text-xl font-black uppercase tracking-tight truncate">Track Conditions</h3>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded flex items-center justify-center" aria-label="Close">
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="p-6 flex flex-col gap-5">
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Season" className={select} value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {MOTOGP_CALENDAR_SEASONS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <select
              aria-label="Race"
              className={`${select} flex-1 min-w-0`}
              value={round ?? ''}
              onChange={(e) => setRound(Number(e.target.value))}
            >
              {events.map((ev) => (
                <option key={ev.round} value={ev.round}>
                  R{ev.round} · {ev.name.replace('Grand Prix of ', '').replace(' Grand Prix', '')}
                </option>
              ))}
            </select>
          </div>

          {result && (
            <p className="font-f1-sans text-xs text-[#888899] -mt-2">
              {result.circuit}
              {result.place ? `, ${result.place}` : ''}
            </p>
          )}
          {error && <p className="font-mono-f1 text-xs text-[#E8C547]">{error}</p>}

          <Session label="Race" c={result?.conditions?.race} />
          {result?.sprint.length ? <Session label="Sprint" c={result.conditions?.sprint} /> : null}
        </div>

        <div
          className={`px-6 py-4 border-t flex justify-between items-center gap-3 ${
            isDark ? 'bg-[#14141A] border-[#22222A]' : 'bg-[#F4F4F8] border-[#E2E2E8]'
          }`}
        >
          <span className="font-f1-sans text-[10px] text-[#888899]">As published by MotoGP for each session.</span>
          <button onClick={onClose} className="bg-[#E10600] text-white font-bold uppercase tracking-wider text-xs px-6 py-2 rounded">
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

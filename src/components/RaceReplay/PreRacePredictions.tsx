/**
 * Pre-race predictions under the replay: the predicted finishing order and each driver's
 * chance of retiring. Both come from stored files (the models never run in the browser) and
 * were made from information available before the race: the finishing order after qualifying,
 * with the real grid as an input; the retirement chances before the start.
 *
 * Only the predictions are shown, not the result, so they do not spoil the replay.
 */

import React from 'react';
import type { FinishPrediction } from '../../replay/podiumPrediction';
import type { DriverMeta } from '../../replay/types';

interface PreRacePredictionsProps {
  prediction: FinishPrediction;
  /** The replay's drivers, by number; used for team colours and full names. */
  drivers: Map<number, DriverMeta>;
}

export const PreRacePredictions: React.FC<PreRacePredictionsProps> = ({ prediction, drivers }) => {
  const meta = new Map([...drivers.values()].map((d) => [d.acronym, d]));
  const byRisk = [...prediction.drivers].sort((a, b) => b.dnfProbability - a.dnfProbability);
  const maxRisk = Math.max(0.01, ...byRisk.map((d) => d.dnfProbability));

  return (
    <div className="border-t border-[#22222A] p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="font-f1-sans text-[11px] font-black uppercase tracking-[0.18em] text-[#E8C547]">
          Pre-race predictions
        </h4>
        <span className="font-mono-f1 text-[10px] text-[#6A6A78]">
          made from earlier races only · not the result
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Predicted finishing order */}
        <section className="border border-[#22222A] rounded-[3px] bg-[#0D0D12]">
          <div className="px-3 py-2 border-b border-[#22222A] flex justify-between items-baseline">
            <span className="font-f1-sans text-[10px] font-black uppercase tracking-[0.16em] text-[#D6D6E0]">
              Predicted finishing order
            </span>
            <span className="font-mono-f1 text-[9px] text-[#6A6A78]">after qualifying</span>
          </div>
          <div className="grid grid-cols-[28px_1fr_44px_40px] gap-x-2 px-3 py-1.5 font-f1-sans text-[9px] font-bold uppercase tracking-[0.14em] text-[#6A6A78]">
            <span>Pos</span>
            <span>Driver</span>
            <span className="text-right">Grid</span>
            <span className="text-right" title="Places gained (+) or lost (−) against the starting grid">±</span>
          </div>
          <div className="max-h-[300px] overflow-y-auto">
            {prediction.drivers.map((d) => {
              const m = meta.get(d.code);
              const change = d.grid != null ? d.grid - d.predictedFinish : null;
              return (
                <div
                  key={d.code}
                  className="grid grid-cols-[28px_1fr_44px_40px] gap-x-2 px-3 py-1 items-center font-mono-f1 text-[11px] text-[#D6D6E0] border-t border-[#16161D]"
                >
                  <span className="font-black">{d.predictedFinish}</span>
                  <span className="flex items-center gap-2 min-w-0" title={m?.fullName ?? d.code}>
                    <span className="w-1 h-3.5 rounded-[1px] shrink-0" style={{ backgroundColor: m?.color ?? '#888899' }} />
                    <span className="font-bold">{d.code}</span>
                    <span className="text-[#6A6A78] text-[10px] truncate">{d.team}</span>
                  </span>
                  <span className="text-right text-[#9A9AA8]">{d.grid ?? '—'}</span>
                  <span
                    className="text-right font-bold"
                    style={{ color: change == null || change === 0 ? '#6A6A78' : change > 0 ? '#00E701' : '#FF5A4F' }}
                  >
                    {change == null || change === 0 ? '–' : change > 0 ? `▲${change}` : `▼${-change}`}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Retirement risk */}
        <section className="border border-[#22222A] rounded-[3px] bg-[#0D0D12]">
          <div className="px-3 py-2 border-b border-[#22222A] flex justify-between items-baseline">
            <span className="font-f1-sans text-[10px] font-black uppercase tracking-[0.16em] text-[#D6D6E0]">
              Retirement risk
            </span>
            <span className="font-mono-f1 text-[9px] text-[#6A6A78]">
              expected retirements: {prediction.expectedRetirements.toFixed(1)}
            </span>
          </div>
          <div className="max-h-[332px] overflow-y-auto py-1">
            {byRisk.map((d) => {
              const m = meta.get(d.code);
              return (
                <div key={d.code} className="grid grid-cols-[44px_1fr_40px] gap-x-2 px-3 py-1 items-center font-mono-f1 text-[11px]">
                  <span className="font-bold text-[#D6D6E0]" title={m?.fullName ?? d.code}>
                    {d.code}
                  </span>
                  <span className="h-2 bg-[#1C1C24] rounded-sm overflow-hidden">
                    <span
                      className="block h-full rounded-sm"
                      style={{ width: `${(d.dnfProbability / maxRisk) * 100}%`, backgroundColor: m?.color ?? '#888899' }}
                    />
                  </span>
                  <span className="text-right text-[#9A9AA8]">{Math.round(d.dnfProbability * 100)}%</span>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <p className="font-f1-sans text-[10px] leading-relaxed text-[#6A6A78]">
        Gradient-boosting models from the collaborator's notebook, each trained only on races before this one. The
        finishing order uses the real grid; over 2026 it beats simply keeping the grid order in only 5 to 7 of 16 races,
        so read it as a lean, not a forecast. Retirement chances are close to each team's past retirement rate.
      </p>
    </div>
  );
};

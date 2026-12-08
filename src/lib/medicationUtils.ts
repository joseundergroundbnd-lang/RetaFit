import { MedicationLog } from '../types/retafit';

export const TESTO_PRIMA_LABEL = 'Testo + Prima';

export function isTestoPrimaCombinedName(name: string): boolean {
  const n = name.trim().toLowerCase();
  return n.includes('testo') && n.includes('prima');
}

export function isTestoOrPrimaName(name: string): boolean {
  const n = name.trim().toLowerCase();
  return (
    n.includes('testo') ||
    n.includes('prima') ||
    n.includes('primobolan') ||
    n.includes('testosterona')
  );
}

export interface ConsolidatedMedicationLog extends MedicationLog {
  sourceIds: string[];
}

/**
 * Consolidates multiple Testo / Prima / Testo + Prima entries on the SAME date
 * into a single combined "Testo + Prima" entry so each administration day is
 * counted and displayed once with both compounds together.
 */
export function consolidateDayMedications(dayMeds: MedicationLog[]): ConsolidatedMedicationLog[] {
  const others: ConsolidatedMedicationLog[] = [];
  const tpEntries: MedicationLog[] = [];

  for (const m of dayMeds) {
    if (isTestoOrPrimaName(m.medName)) {
      tpEntries.push(m);
    } else {
      others.push({ ...m, sourceIds: [m.id] });
    }
  }

  if (tpEntries.length === 0) {
    return others;
  }

  if (tpEntries.length === 1) {
    const single = tpEntries[0];
    return [
      ...others,
      {
        ...single,
        medName: TESTO_PRIMA_LABEL,
        sourceIds: [single.id],
      },
    ];
  }

  // Multiple entries on the same day: distinguish accidental duplicates of "Testo + Prima"
  // vs separate "Testo" + "Prima" logs entered on the same date.
  const primary = tpEntries[0];
  const hasSeparateTesto = tpEntries.some(
    (m) => m.medName.toLowerCase().includes('testo') && !m.medName.toLowerCase().includes('prima')
  );
  const hasSeparatePrima = tpEntries.some(
    (m) => m.medName.toLowerCase().includes('prima') && !m.medName.toLowerCase().includes('testo')
  );

  let combinedVolume: number;
  if (hasSeparateTesto && hasSeparatePrima) {
    combinedVolume = Number(
      tpEntries.reduce((acc, m) => acc + (m.volumeMl || 0), 0).toFixed(2)
    );
  } else {
    // Accidental duplicate of the same combined entry: keep the highest declared volume once
    combinedVolume = Number(
      Math.max(...tpEntries.map((m) => m.volumeMl || 0)).toFixed(2)
    );
  }

  const distinctNotes = Array.from(
    new Set(
      tpEntries
        .map((m) => m.notes?.trim())
        .filter((n): n is string => Boolean(n && n !== 'Control conjunto Testo + Prima'))
    )
  );

  const combinedConc = tpEntries.find((m) => m.concentrationMgMl !== null)?.concentrationMgMl ?? null;

  return [
    ...others,
    {
      ...primary,
      medName: TESTO_PRIMA_LABEL,
      volumeMl: combinedVolume,
      concentrationMgMl: combinedConc,
      notes:
        distinctNotes.length > 0
          ? distinctNotes.join(' · ')
          : primary.notes ?? 'Control conjunto Testo + Prima',
      sourceIds: tpEntries.map((m) => m.id),
    },
  ];
}

export function consolidateAllMedications(meds: MedicationLog[]): ConsolidatedMedicationLog[] {
  const byDate = new Map<string, MedicationLog[]>();
  for (const m of meds) {
    const list = byDate.get(m.date) ?? [];
    list.push(m);
    byDate.set(m.date, list);
  }

  const result: ConsolidatedMedicationLog[] = [];
  for (const dayList of byDate.values()) {
    result.push(...consolidateDayMedications(dayList));
  }
  return result;
}

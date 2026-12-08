import {
  DailyLog,
  MedicationLog,
  ProgressReport,
  ReportPeriodType,
  UserProfile,
} from '../types/retafit';
import { averageNonNull, formatFullDateEs, sortLogsAsc } from './calculations';
import { consolidateAllMedications } from './medicationUtils';

export interface AvailablePeriodOption {
  periodType: ReportPeriodType;
  periodKey: string;
  periodLabel: string;
  startDate: string;
  endDate: string;
  daysCount: number;
}

function getMondayOfIsoWeek(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = (dt.getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
  dt.setUTCDate(dt.getUTCDate() - dayOfWeek);
  return dt.toISOString().slice(0, 10);
}

function addDaysIso(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function getIsoWeekKey(mondayStr: string): string {
  const [y, m, d] = mondayStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const thursday = new Date(dt.getTime());
  thursday.setUTCDate(thursday.getUTCDate() + 3);
  const weekYear = thursday.getUTCFullYear();
  const jan4 = new Date(Date.UTC(weekYear, 0, 4));
  const jan4Day = (jan4.getUTCDay() + 6) % 7;
  const week1Monday = new Date(jan4.getTime());
  week1Monday.setUTCDate(jan4.getUTCDate() - jan4Day);
  const diffDays = Math.round((dt.getTime() - week1Monday.getTime()) / (1000 * 60 * 60 * 24));
  const weekNum = Math.floor(diffDays / 7) + 1;
  return `${weekYear}-W${String(weekNum).padStart(2, '0')}`;
}

function getMonthEndIso(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${yearMonth}-${String(lastDay).padStart(2, '0')}`;
}

function formatMonthLabelEs(yearMonth: string): string {
  const [y, m] = yearMonth.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, 1));
  const raw = dt.toLocaleDateString('es-ES', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function formatWeekLabelEs(startDate: string, endDate: string): string {
  const [, sm, sd] = startDate.split('-');
  const [ey, em, ed] = endDate.split('-');
  return `Semana ${sd}/${sm} – ${ed}/${em}/${ey}`;
}

export function getAvailableReportPeriods(
  logs: DailyLog[],
  meds: MedicationLog[],
  periodType: ReportPeriodType
): AvailablePeriodOption[] {
  const allDates = Array.from(
    new Set([...logs.map((l) => l.date), ...meds.map((m) => m.date)])
  ).sort((a, b) => a.localeCompare(b));

  if (allDates.length === 0) return [];

  const buckets = new Map<string, AvailablePeriodOption>();

  allDates.forEach((date) => {
    if (periodType === 'weekly') {
      const startDate = getMondayOfIsoWeek(date);
      const endDate = addDaysIso(startDate, 6);
      const periodKey = getIsoWeekKey(startDate);
      const existing = buckets.get(periodKey);
      if (existing) {
        existing.daysCount += 1;
      } else {
        buckets.set(periodKey, {
          periodType: 'weekly',
          periodKey,
          periodLabel: formatWeekLabelEs(startDate, endDate),
          startDate,
          endDate,
          daysCount: 1,
        });
      }
    } else {
      const ym = date.slice(0, 7);
      const startDate = `${ym}-01`;
      const endDate = getMonthEndIso(ym);
      const existing = buckets.get(ym);
      if (existing) {
        existing.daysCount += 1;
      } else {
        buckets.set(ym, {
          periodType: 'monthly',
          periodKey: ym,
          periodLabel: formatMonthLabelEs(ym),
          startDate,
          endDate,
          daysCount: 1,
        });
      }
    }
  });

  return Array.from(buckets.values()).sort((a, b) => b.endDate.localeCompare(a.endDate));
}

export function generateProgressReport(
  logs: DailyLog[],
  meds: MedicationLog[],
  profile: UserProfile,
  period: AvailablePeriodOption
): ProgressReport {
  const periodLogs = sortLogsAsc(logs).filter(
    (l) => l.date >= period.startDate && l.date <= period.endDate
  );
  const periodMeds = consolidateAllMedications(
    meds.filter((m) => m.date >= period.startDate && m.date <= period.endDate)
  ).sort((a, b) => a.date.localeCompare(b.date));

  const targetWeight = Number((profile.referenceWeightKg - profile.targetLossKg).toFixed(2));
  const weightLogs = periodLogs.filter((l) => l.weightKg !== null);
  const startWeight = weightLogs[0]?.weightKg ?? null;
  const endWeight = weightLogs[weightLogs.length - 1]?.weightKg ?? null;
  const weightDeltaKg =
    startWeight !== null && endWeight !== null && weightLogs.length >= 2
      ? Number((endWeight - startWeight).toFixed(2))
      : null;

  const cal = averageNonNull(periodLogs.map((l) => l.calories));
  const pro = averageNonNull(periodLogs.map((l) => l.proteinG));
  const carb = averageNonNull(periodLogs.map((l) => l.carbsG));
  const fat = averageNonNull(periodLogs.map((l) => l.fatG));
  const act = averageNonNull(periodLogs.map((l) => l.activeCalories));
  const steps = averageNonNull(periodLogs.map((l) => l.steps));
  const exMin = averageNonNull(periodLogs.map((l) => l.exerciseDurationMin));

  const avgCalories = cal.avg !== null ? Math.round(cal.avg) : null;
  const avgProteinG = pro.avg !== null ? Math.round(pro.avg) : null;
  const avgCarbsG = carb.avg !== null ? Math.round(carb.avg) : null;
  const avgFatG = fat.avg !== null ? Math.round(fat.avg) : null;
  const avgActiveCalories = act.avg !== null ? Math.round(act.avg) : null;
  const avgSteps = steps.avg !== null ? Math.round(steps.avg) : null;
  const avgExerciseMin = exMin.avg !== null ? Math.round(exMin.avg) : null;

  const estimatedDeficitKcal =
    avgCalories !== null ? Math.round(profile.estimatedTdee - avgCalories) : null;

  // Summarize medications grouped by name
  const medGrouped = new Map<string, { count: number; totalMl: number }>();
  periodMeds.forEach((m) => {
    const prev = medGrouped.get(m.medName) ?? { count: 0, totalMl: 0 };
    medGrouped.set(m.medName, {
      count: prev.count + 1,
      totalMl: Number((prev.totalMl + m.volumeMl).toFixed(2)),
    });
  });

  const medicationsSummary = Array.from(medGrouped.entries()).map(([name, info]) =>
    info.totalMl > 0
      ? `${name}: ${info.count} reg. (${info.totalMl} ml)`
      : `${name}: ${info.count} reg.`
  );

  // Build findings across all 5 pillars
  const findings: string[] = [];
  const recommendations: string[] = [];

  const isWeekly = period.periodType === 'weekly';
  const expectedDays = isWeekly ? 7 : Number(period.endDate.slice(8, 10));
  const daysLogged = new Set([...periodLogs.map((l) => l.date), ...periodMeds.map((m) => m.date)]).size;

  // 1. Peso
  if (weightDeltaKg !== null && startWeight !== null && endWeight !== null) {
    const remaining = Number((endWeight - targetWeight).toFixed(2));
    if (weightDeltaKg < -0.1) {
      findings.push(
        `Peso: descenso de ${Math.abs(weightDeltaKg).toFixed(2)} kg (${startWeight.toFixed(2)} → ${endWeight.toFixed(2)} kg en ${weightLogs.length} pesajes). Restan ${Math.max(0, remaining).toFixed(2)} kg hasta tu objetivo de ${targetWeight} kg.`
      );
      if (isWeekly && Math.abs(weightDeltaKg) > 1.3) {
        recommendations.push(
          'El ritmo semanal supera 1,2 kg/semana; asegúrate de mantener hidratación, electrolitos y un aporte proteico alto para evitar pérdida de masa muscular.'
        );
      }
    } else if (weightDeltaKg > 0.15) {
      findings.push(
        `Peso: repunte de +${weightDeltaKg.toFixed(2)} kg (${startWeight.toFixed(2)} → ${endWeight.toFixed(2)} kg en ${weightLogs.length} pesajes). Puede reflejar retención hídrica, glucógeno o exceso puntual de ingesta.`
      );
      recommendations.push(
        'Revisa el pesaje en ayunas al menos 4–5 días por semana para filtrar fluctuaciones de agua y confirmar si la media móvil de 7 días vuelve a descender.'
      );
    } else {
      findings.push(
        `Peso: estabilidad en el tramo (${startWeight.toFixed(2)} → ${endWeight.toFixed(2)} kg, variación ${weightDeltaKg >= 0 ? '+' : ''}${weightDeltaKg.toFixed(2)} kg con ${weightLogs.length} pesajes).`
      );
    }
  } else if (weightLogs.length === 1 && endWeight !== null) {
    findings.push(
      `Peso: solo 1 pesaje registrado (${endWeight.toFixed(2)} kg); insuficiente para calcular tendencia dentro de este ${isWeekly ? 'tramo semanal' : 'mes'}.`
    );
    recommendations.push(
      'Registra al menos 3–4 pesajes semanales en condiciones similares (en ayunas) para que la tendencia refleje evolución real y no ruido diario.'
    );
  } else {
    findings.push('Peso: sin registros de peso en este periodo.');
    recommendations.push('Incluye pesajes periódicos para poder correlacionar tu déficit calórico con la evolución real del peso.');
  }

  // 2. Calorías y déficit estimado
  if (avgCalories !== null && estimatedDeficitKcal !== null) {
    const diffTarget = avgCalories - profile.targetCalories;
    findings.push(
      `Balance calórico: media de ${avgCalories.toLocaleString('es-ES')} kcal/día en ${cal.count} días (objetivo ${profile.targetCalories.toLocaleString('es-ES')} kcal/día; ${diffTarget <= 0 ? `${Math.abs(diffTarget)} kcal por debajo` : `+${diffTarget} kcal por encima`}). Déficit estimado frente a GET (${profile.estimatedTdee.toLocaleString('es-ES')} kcal): ${estimatedDeficitKcal >= 0 ? `-${estimatedDeficitKcal}` : `+${Math.abs(estimatedDeficitKcal)}`} kcal/día.`
    );

    if (estimatedDeficitKcal > 950) {
      recommendations.push(
        `Tu déficit medio estimado (${estimatedDeficitKcal} kcal/día) es bastante agresivo. Si notas fatiga o dificultad para rendir en fuerza, sube ligeramente la ingesta hacia ${profile.targetCalories} kcal priorizando proteína e hidratos alrededor del entrenamiento.`
      );
    } else if (estimatedDeficitKcal < 250) {
      recommendations.push(
        `El margen de déficit estimado (${estimatedDeficitKcal} kcal/día) es estrecho para avanzar hacia -${profile.targetLossKg} kg. Ajusta entre 150 y 300 kcal/día en hidratos/grasas o incrementa la caminata diaria.`
      );
    } else {
      recommendations.push(
        `Mantén este rango calórico (déficit estimado de ~${estimatedDeficitKcal} kcal/día): es sostenible y coherente con una pérdida progresiva hacia ${targetWeight} kg.`
      );
    }
  } else {
    findings.push('Balance calórico: sin registros de calorías en este periodo.');
    recommendations.push('Registra calorías y macros al menos 5 días por semana para validar que tu déficit real coincide con tu objetivo.');
  }

  // 3. Proteínas y macronutrientes
  if (avgProteinG !== null) {
    const refW = endWeight ?? profile.referenceWeightKg;
    const proteinPerKg = Number((avgProteinG / refW).toFixed(2));
    const proPct = Math.round((avgProteinG / Math.max(1, profile.targetProteinG)) * 100);
    findings.push(
      `Macronutrientes: proteínas medias de ${avgProteinG} g/día (${proPct}% del objetivo de ${profile.targetProteinG} g; ${proteinPerKg} g/kg de peso), hidratos ${avgCarbsG ?? '—'} g/día (obj. ${profile.targetCarbsG} g) y grasas ${avgFatG ?? '—'} g/día (obj. ${profile.targetFatG} g).`
    );

    if (avgProteinG < profile.targetProteinG * 0.9) {
      const gap = profile.targetProteinG - avgProteinG;
      recommendations.push(
        `Aumenta la proteína en ~${gap} g/día para alcanzar los ${profile.targetProteinG} g objetivo y proteger al máximo la masa muscular durante la pérdida de peso.`
      );
    } else {
      recommendations.push(
        `Excelente cumplimiento proteico (${avgProteinG} g/día, ${proteinPerKg} g/kg). Mantén esta prioridad diaria junto con estímulo de fuerza.`
      );
    }

    if (avgFatG !== null && avgFatG < 45) {
      recommendations.push(
        `Las grasas medias (${avgFatG} g/día) están por debajo de 45 g; procura mantener al menos 50–60 g de grasas saludables para soporte hormonal y saciedad.`
      );
    } else if (avgFatG !== null && avgFatG > profile.targetFatG + 15) {
      recommendations.push(
        `Las grasas medias (${avgFatG} g/día) superan tu objetivo (${profile.targetFatG} g); moderar aceites y extras te dará más margen calórico sin sacrificar proteína.`
      );
    }
  }

  // 4. Actividad física
  const exerciseDays = periodLogs.filter(
    (l) => Boolean(l.exerciseType && l.exerciseType.trim()) || (l.exerciseDurationMin ?? 0) > 0
  ).length;
  if (avgActiveCalories !== null || avgSteps !== null || exerciseDays > 0) {
    const parts: string[] = [];
    if (avgActiveCalories !== null) parts.push(`${avgActiveCalories} kcal activas/día (${act.count} días)`);
    if (avgSteps !== null) parts.push(`${avgSteps.toLocaleString('es-ES')} pasos/día`);
    if (exerciseDays > 0) parts.push(`${exerciseDays} sesiones de ejercicio registradas`);
    findings.push(`Actividad física: ${parts.join(' · ')}.`);

    if (avgActiveCalories !== null && avgActiveCalories < 450) {
      recommendations.push(
        'La media de calorías activas está por debajo de 450 kcal/día. Refuerza la caminata diaria de ~60 min y 2–3 sesiones de fuerza ligera para sostener el gasto y preservar músculo.'
      );
    } else if (exerciseDays === 0) {
      recommendations.push(
        'Anota el tipo y duración de tus entrenamientos de fuerza/caminata para evaluar mejor cómo responde tu composición corporal.'
      );
    }
  } else {
    findings.push('Actividad física: sin datos de calorías activas, pasos ni sesiones en este periodo.');
    recommendations.push('Registra las calorías activas de tu reloj y tus sesiones de fuerza para cruzar gasto y evolución de peso.');
  }

  // 5. Medicación (estrictamente descriptivo, incluyendo Testo + Prima)
  if (medicationsSummary.length > 0) {
    findings.push(
      `Medicación registrada (contexto descriptivo): ${medicationsSummary.join(' · ')}.`
    );
  } else {
    findings.push('Medicación registrada: ninguna administración anotada en este periodo.');
  }

  // Consistencia de registro
  if (daysLogged < Math.min(4, expectedDays)) {
    recommendations.push(
      `Solo hay ${daysLogged} días registrados en este periodo; mejorar la constancia de registro hará mucho más fiables las interpretaciones futuras.`
    );
  }

  recommendations.push(
    'Recuerda que los registros de medicación (incluyendo Mounjaro, Retatrutida o Testo + Prima) se muestran solo a título descriptivo: cualquier ajuste de pauta debe consultarse siempre con un profesional sanitario.'
  );

  // Executive summary sentence
  const summaryParts: string[] = [];
  if (weightDeltaKg !== null) {
    summaryParts.push(
      `Variación de peso de ${weightDeltaKg > 0 ? '+' : ''}${weightDeltaKg.toFixed(2)} kg`
    );
  } else if (endWeight !== null) {
    summaryParts.push(`Peso registrado en ${endWeight.toFixed(2)} kg`);
  }
  if (avgCalories !== null) {
    summaryParts.push(`media de ${avgCalories.toLocaleString('es-ES')} kcal/día`);
  }
  if (avgProteinG !== null) {
    summaryParts.push(`${avgProteinG} g/día de proteína`);
  }
  if (avgActiveCalories !== null) {
    summaryParts.push(`${avgActiveCalories} kcal activas/día`);
  }

  const summaryText =
    summaryParts.length > 0
      ? `Resumen del periodo (${formatFullDateEs(period.startDate)} – ${formatFullDateEs(period.endDate)}): ${summaryParts.join(', ')}.`
      : `Resumen del periodo (${formatFullDateEs(period.startDate)} – ${formatFullDateEs(period.endDate)}): ${daysLogged} días con actividad registrada.`;

  return {
    id: `report-${period.periodType}-${period.periodKey}`,
    periodType: period.periodType,
    periodKey: period.periodKey,
    periodLabel: period.periodLabel,
    startDate: period.startDate,
    endDate: period.endDate,
    createdAt: new Date().toISOString(),
    summaryText,
    findings,
    recommendations,
    metrics: {
      daysLogged,
      weightDays: weightLogs.length,
      startWeight,
      endWeight,
      weightDeltaKg,
      avgCalories,
      avgProteinG,
      avgCarbsG,
      avgFatG,
      avgActiveCalories,
      avgSteps,
      avgExerciseMin,
      estimatedDeficitKcal,
      medicationsSummary,
    },
  };
}

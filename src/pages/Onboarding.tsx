import { useState } from 'react';
import type { FormEvent } from 'react';
import { ArrowLeft, ArrowRight, Sparkles } from 'lucide-react';
import { Navigate, useNavigate } from 'react-router';
import { DEFAULT_SETTINGS } from '@shared/settings';
import type { GeoPlace } from '@shared/types';
import { CityPicker } from '@/components/weather/CityPicker';
import { WorkHoursFields } from '@/components/WorkHoursFields';
import { Button, Field, Input } from '@/components/ui/primitives';
import { ru, formatTemplate } from '@/i18n/ru';
import { errorMessage } from '@/lib/notify';
import { useSettings, useUpdateSettings } from '@/lib/queries';

const TOTAL_STEPS = 2;

interface Draft {
  userName: string;
  city: GeoPlace | null;
  workDays: number[];
  workStart: string;
  workEnd: string;
}

function initialDraft(): Draft {
  return {
    userName: '',
    city: null,
    workDays: DEFAULT_SETTINGS.workDays,
    workStart: DEFAULT_SETTINGS.workStart,
    workEnd: DEFAULT_SETTINGS.workEnd,
  };
}

/** Первый запуск: имя, город и рабочие часы в два шага. */
export function OnboardingPage() {
  const navigate = useNavigate();
  const settings = useSettings();
  const update = useUpdateSettings(true);
  const [step, setStep] = useState(1);
  const [draft, setDraft] = useState<Draft>(initialDraft);

  if (settings.data?.onboardingDone) return <Navigate to="/" replace />;

  const patch = (value: Partial<Draft>) => setDraft((prev) => ({ ...prev, ...value }));
  const invalidHours = draft.workEnd <= draft.workStart;

  const finish = () => {
    update.mutate(
      { ...draft, userName: draft.userName.trim(), workDays: [...draft.workDays].sort((a, b) => a - b), onboardingDone: true },
      { onSuccess: () => void navigate('/', { replace: true }) },
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (step === 1) setStep(2);
    else finish();
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-gradient-to-b from-indigo-50 via-background to-background p-4 dark:from-indigo-950/40">
      <form
        onSubmit={submit}
        className="w-full max-w-lg rounded-2xl border border-border bg-background p-6 shadow-xl sm:p-8"
      >
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white">
            <Sparkles size={20} />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {formatTemplate(ru.onboarding.step, { current: step, total: TOTAL_STEPS })}
            </p>
            <h1 className="text-xl font-semibold">{step === 1 ? ru.onboarding.welcome : ru.onboarding.workTitle}</h1>
          </div>
        </div>

        <p className="mt-4 text-sm text-muted-foreground">
          {step === 1 ? ru.onboarding.intro : ru.onboarding.workHint}
        </p>

        <div className="mt-6 space-y-5">
          {step === 1 ? (
            <>
              <Field label={ru.onboarding.nameLabel} hint={ru.onboarding.nameHint} htmlFor="onboarding-name">
                <Input
                  id="onboarding-name"
                  autoFocus
                  value={draft.userName}
                  onChange={(event) => patch({ userName: event.target.value })}
                  placeholder={ru.onboarding.namePlaceholder}
                  maxLength={80}
                />
              </Field>
              <Field label={ru.onboarding.cityLabel} hint={ru.onboarding.cityHint} htmlFor="onboarding-city">
                <CityPicker id="onboarding-city" value={draft.city} onChange={(city) => patch({ city })} />
              </Field>
            </>
          ) : (
            <WorkHoursFields
              days={draft.workDays}
              start={draft.workStart}
              end={draft.workEnd}
              onDays={(workDays) => patch({ workDays })}
              onStart={(workStart) => patch({ workStart })}
              onEnd={(workEnd) => patch({ workEnd })}
              disabled={update.isPending}
            />
          )}
        </div>

        {update.isError && (
          <p role="alert" className="mt-4 text-sm text-destructive">
            {errorMessage(update.error)}
          </p>
        )}

        <div className="mt-8 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {step === 2 && (
              <Button variant="ghost" size="sm" onClick={() => setStep(1)}>
                <ArrowLeft size={16} />
                {ru.common.back}
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={finish} disabled={update.isPending}>
              {ru.onboarding.skip}
            </Button>
          </div>
          <Button type="submit" disabled={update.isPending || (step === 2 && invalidHours)}>
            {step === 1 ? ru.common.next : ru.onboarding.start}
            <ArrowRight size={16} />
          </Button>
        </div>
      </form>
    </div>
  );
}

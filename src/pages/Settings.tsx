import { useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, Bot, Database, Download, Monitor, Moon, Plug, Send, Sun, Upload, type LucideIcon } from 'lucide-react';
import { toast } from 'sonner';
import { DEFAULT_REMINDER_OPTIONS } from '@shared/constants';
import { LLM_PRESETS, type SettingsView } from '@shared/settings';
import type { GeoPlace } from '@shared/types';
import { PageHeader } from '@/components/layout/PageHeader';
import { CityPicker } from '@/components/weather/CityPicker';
import { WorkHoursFields } from '@/components/WorkHoursFields';
import { NumberStepper, TimeField } from '@/components/ui/dateTime';
import { ChoiceChips, SimpleSelect, Switch } from '@/components/ui/forms';
import { ConfirmDialog } from '@/components/ui/overlays';
import { Badge, Button, Field, Input, Spinner, Textarea } from '@/components/ui/primitives';
import { backupApi } from '@/lib/endpoints';
import { formatDayMonth, noon } from '@/lib/dates';
import { ru, formatTemplate } from '@/i18n/ru';
import { errorMessage } from '@/lib/notify';
import { keys, useBackups, useCreateBackup, useImportBackup, useLlmTest, useSettings, useTelegramTest, useUpdateSettings } from '@/lib/queries';
import { useUiStore, type Theme } from '@/stores/ui';
import { cn } from '@/lib/cn';

function Section({ title, hint, children, footer }: { title: ReactNode; hint?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface/60 p-5 sm:p-6">
      <h2 className="text-base font-semibold">{title}</h2>
      {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
      <div className="mt-5">{children}</div>
      {footer && <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-border pt-4">{footer}</div>}
    </section>
  );
}

const SAVE_ERROR_CLASS = 'text-sm text-destructive';

function SaveError({ error }: { error: unknown }) {
  return <p className={SAVE_ERROR_CLASS}>{errorMessage(error)}</p>;
}

// --- Общие -------------------------------------------------------------------

function reminderLabel(minutes: number): string {
  if (minutes === 0) return ru.settings.reminderAtStart;
  if (minutes === 1440) return ru.settings.reminderDayBefore;
  return formatTemplate(ru.settings.reminderMinutes, { minutes });
}

/** Стандартные значения плюс нестандартные, уже сохранённые в настройках. */
function reminderOptions(current: number[]): Array<{ value: number; label: string }> {
  const values = Array.from(new Set<number>([...DEFAULT_REMINDER_OPTIONS, ...current])).sort((a, b) => a - b);
  return values.map((value) => ({ value, label: reminderLabel(value) }));
}

function sameCity(a: GeoPlace | null, b: GeoPlace | null): boolean {
  return (
    a === b ||
    (a !== null && b !== null && a.name === b.name && a.latitude === b.latitude && a.longitude === b.longitude)
  );
}

const sortedKey = (values: number[]) => [...values].sort((a, b) => a - b).join(',');

function GeneralSection({ settings }: { settings: SettingsView }) {
  const [name, setName] = useState(settings.userName);
  const [city, setCity] = useState<GeoPlace | null>(settings.city);
  const [reminders, setReminders] = useState<number[]>(settings.defaultReminders);
  const save = useUpdateSettings(true);

  const dirty =
    name.trim() !== settings.userName || !sameCity(city, settings.city) || sortedKey(reminders) !== sortedKey(settings.defaultReminders);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(
      { userName: name.trim(), city, defaultReminders: [...reminders].sort((a, b) => a - b) },
      { onSuccess: () => toast.success(ru.settings.saved) },
    );
  };

  return (
    <Section
      title={ru.settings.general}
      hint={ru.settings.generalHint}
      footer={
        <>
          <Button type="submit" form="settings-general" disabled={!dirty || save.isPending}>
            {ru.common.save}
          </Button>
          {save.isError && <SaveError error={save.error} />}
        </>
      }
    >
      <form id="settings-general" onSubmit={submit} className="space-y-5">
        <Field label={ru.settings.nameLabel} htmlFor="settings-name">
          <Input id="settings-name" value={name} onChange={(event) => setName(event.target.value)} maxLength={80} />
        </Field>
        <Field label={ru.settings.cityLabel} htmlFor="settings-city">
          <CityPicker id="settings-city" value={city} onChange={setCity} />
        </Field>
        <Field label={ru.settings.remindersLabel} hint={ru.settings.remindersHint}>
          <ChoiceChips
            ariaLabel={ru.settings.remindersLabel}
            options={reminderOptions(settings.defaultReminders)}
            value={reminders}
            onChange={setReminders}
          />
        </Field>
      </form>
    </Section>
  );
}

// --- Рабочие часы ------------------------------------------------------------

function WorkSection({ settings }: { settings: SettingsView }) {
  const [days, setDays] = useState<number[]>(settings.workDays);
  const [start, setStart] = useState(settings.workStart);
  const [end, setEnd] = useState(settings.workEnd);
  const save = useUpdateSettings(true);
  const invalid = end <= start;
  const dirty = sortedKey(days) !== sortedKey(settings.workDays) || start !== settings.workStart || end !== settings.workEnd;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate(
      { workDays: [...days].sort((a, b) => a - b), workStart: start, workEnd: end },
      { onSuccess: () => toast.success(ru.settings.saved) },
    );
  };

  return (
    <Section
      title={ru.settings.workTitle}
      hint={ru.settings.workHint}
      footer={
        <>
          <Button type="submit" form="settings-work" disabled={!dirty || invalid || save.isPending}>
            {ru.common.save}
          </Button>
          {save.isError && <SaveError error={save.error} />}
        </>
      }
    >
      <form id="settings-work" onSubmit={submit}>
        <WorkHoursFields days={days} start={start} end={end} onDays={setDays} onStart={setStart} onEnd={setEnd} />
      </form>
    </Section>
  );
}

// --- Внешний вид -------------------------------------------------------------

const THEME_OPTIONS: ReadonlyArray<{ value: Theme; label: string; hint: string; icon: LucideIcon }> = [
  { value: 'light', label: ru.theme.light, hint: ru.theme.lightHint, icon: Sun },
  { value: 'dark', label: ru.theme.dark, hint: ru.theme.darkHint, icon: Moon },
  { value: 'system', label: ru.theme.system, hint: ru.theme.systemHint, icon: Monitor },
];

function AppearanceSection() {
  const theme = useUiStore((state) => state.theme);
  const setTheme = useUiStore((state) => state.setTheme);

  return (
    <Section title={ru.settings.appearance} hint={ru.settings.appearanceHint}>
      <div role="radiogroup" aria-label={ru.theme.label} className="grid gap-3 sm:grid-cols-3">
        {THEME_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={theme === option.value}
            onClick={() => setTheme(option.value)}
            className={cn(
              'flex items-start gap-3 rounded-lg border p-4 text-left transition-colors',
              theme === option.value
                ? 'border-primary bg-accent text-accent-foreground'
                : 'border-border hover:bg-muted',
            )}
          >
            <option.icon size={20} className="mt-0.5 shrink-0" />
            <span className="min-w-0">
              <span className="block text-sm font-medium">{option.label}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{option.hint}</span>
            </span>
          </button>
        ))}
      </div>
    </Section>
  );
}

// --- Данные ------------------------------------------------------------------

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

/** Момент создания из имени файла вида secretary-20261213-1000.db */
function backupTime(name: string): string {
  const match = /-(\d{2})(\d{2})\.db$/.exec(name);
  return match ? `${match[1]}:${match[2]}` : '';
}

function DataSection() {
  const queryClient = useQueryClient();
  const backups = useBackups();
  const create = useCreateBackup();
  const restore = useImportBackup();
  const fileInput = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ name: string; payload: unknown } | null>(null);
  const [exporting, setExporting] = useState(false);

  const onCreate = () => {
    create.mutate(undefined, {
      onSuccess: () => {
        toast.success(ru.settings.backupCreated);
        void queryClient.invalidateQueries({ queryKey: keys.backups });
      },
    });
  };

  const onExport = async () => {
    setExporting(true);
    try {
      await backupApi.exportFile();
      toast.success(ru.settings.exportDone);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setExporting(false);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (fileInput.current) fileInput.current.value = '';
    if (!file) return;
    try {
      const payload: unknown = JSON.parse(await file.text());
      if (typeof payload !== 'object' || payload === null || typeof (payload as { data?: unknown }).data !== 'object') {
        throw new Error(ru.settings.importInvalid);
      }
      setPending({ name: file.name, payload });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const onImport = () => {
    if (!pending) return;
    restore.mutate(pending.payload, {
      onSuccess: () => toast.success(ru.settings.importDone),
      onSettled: () => setPending(null),
    });
  };

  return (
    <Section title={ru.settings.data} hint={ru.settings.dataHint}>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <h3 className="text-sm font-medium">{ru.settings.backupsTitle}</h3>
          <p className="text-sm text-muted-foreground">{ru.settings.backupsHint}</p>
          <Button onClick={onCreate} disabled={create.isPending}>
            {create.isPending ? <Spinner /> : <Database size={16} />}
            {ru.settings.backupNow}
          </Button>
          {backups.isPending ? (
            <Spinner />
          ) : backups.data?.length ? (
            <ul className="divide-y divide-border rounded-lg border border-border text-sm">
              {backups.data.map((backup) => (
                <li key={backup.name} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>
                    {formatDayMonth(noon(backup.date))}
                    <span className="text-muted-foreground"> {backupTime(backup.name)}</span>
                  </span>
                  <span className="text-xs text-muted-foreground">{formatSize(backup.size)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{ru.settings.backupEmpty}</p>
          )}
        </div>

        <div className="space-y-6">
          <div className="space-y-3">
            <h3 className="text-sm font-medium">{ru.settings.exportTitle}</h3>
            <p className="text-sm text-muted-foreground">{ru.settings.exportHint}</p>
            <Button variant="outline" onClick={() => void onExport()} disabled={exporting}>
              {exporting ? <Spinner /> : <Download size={16} />}
              {ru.settings.exportButton}
            </Button>
          </div>
          <div className="space-y-3">
            <h3 className="text-sm font-medium">{ru.settings.importTitle}</h3>
            <p className="text-sm text-muted-foreground">{ru.settings.importHint}</p>
            {/* Само поле скрыто: его открывает кнопка «Выбрать файл» */}
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              tabIndex={-1}
              aria-hidden="true"
              className="sr-only"
              onChange={(event) => void onFile(event.target.files?.[0])}
            />
            <Button variant="outline" onClick={() => fileInput.current?.click()}>
              <Upload size={16} />
              {ru.settings.importButton}
            </Button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open && !restore.isPending) setPending(null);
        }}
        title={ru.settings.importConfirm}
        hint={pending?.name}
        confirmLabel={ru.settings.importButton}
        danger
        onConfirm={onImport}
        pending={restore.isPending}
      />
    </Section>
  );
}

// --- Telegram ----------------------------------------------------------------

function BrowserNotifications() {
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-background/60 px-3 py-2.5">
      <Bell size={16} className="shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 text-sm">{ru.settings.browserNotifications}</span>
      {permission === 'granted' ? (
        <Badge tone="success">{ru.settings.browserGranted}</Badge>
      ) : permission === 'default' ? (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            if (typeof Notification !== 'undefined') void Notification.requestPermission().then(setPermission);
          }}
        >
          {ru.settings.browserEnable}
        </Button>
      ) : (
        <span className="text-xs text-muted-foreground">{ru.settings.browserDenied}</span>
      )}
    </div>
  );
}

function TelegramSection({ settings }: { settings: SettingsView }) {
  const telegram = settings.telegram;
  const save = useUpdateSettings(true);
  const test = useTelegramTest();
  const [enabled, setEnabled] = useState(telegram.enabled);
  const [botToken, setBotToken] = useState('');
  const [clearToken, setClearToken] = useState(false);
  const [chatId, setChatId] = useState(telegram.chatId);
  const [proxyUrl, setProxyUrl] = useState(telegram.proxyUrl);
  const [dailyBriefing, setDailyBriefing] = useState(telegram.dailyBriefing);
  const [briefingTime, setBriefingTime] = useState(telegram.briefingTime);
  const [remindEvents, setRemindEvents] = useState(telegram.remindEvents);
  const [remindTasks, setRemindTasks] = useState(telegram.remindTasks);

  const tokenChanged = botToken.trim() !== '' || clearToken;
  const dirty =
    tokenChanged ||
    enabled !== telegram.enabled ||
    chatId.trim() !== telegram.chatId ||
    proxyUrl.trim() !== telegram.proxyUrl ||
    dailyBriefing !== telegram.dailyBriefing ||
    briefingTime !== telegram.briefingTime ||
    remindEvents !== telegram.remindEvents ||
    remindTasks !== telegram.remindTasks;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const tokenPatch = botToken.trim() !== '' ? { botToken: botToken.trim() } : clearToken ? { botToken: '' } : {};
    save.mutate(
      {
        telegram: {
          enabled,
          chatId: chatId.trim(),
          proxyUrl: proxyUrl.trim(),
          dailyBriefing,
          briefingTime,
          remindEvents,
          remindTasks,
          ...tokenPatch,
        },
      },
      {
        onSuccess: () => {
          setBotToken('');
          setClearToken(false);
          toast.success(ru.settings.saved);
        },
      },
    );
  };

  const runTest = () => {
    test.mutate(
      {
        ...(botToken.trim() !== '' ? { botToken: botToken.trim() } : {}),
        ...(chatId.trim() !== '' ? { chatId: chatId.trim() } : {}),
      },
      {
        onSuccess: () => toast.success(ru.settings.testSent),
        onError: (error) => toast.error(errorMessage(error)),
      },
    );
  };

  return (
    <Section
      title={ru.settings.telegram}
      hint={ru.settings.telegramHint}
      footer={
        <>
          <Button type="submit" form="settings-telegram" disabled={!dirty || save.isPending}>
            {ru.common.save}
          </Button>
          <Button
            variant="outline"
            type="button"
            onClick={runTest}
            disabled={test.isPending || (!telegram.hasBotToken && botToken.trim() === '') || chatId.trim() === ''}
          >
            {test.isPending ? <Spinner /> : <Send size={15} />}
            {test.isPending ? ru.settings.testSending : ru.settings.testButton}
          </Button>
          {save.isError && <SaveError error={save.error} />}
          {test.isError && <SaveError error={test.error} />}
        </>
      }
    >
      <form id="settings-telegram" onSubmit={submit} className="space-y-5">
        <div className="flex items-center gap-3">
          <Switch id="settings-telegram-enabled" checked={enabled} onCheckedChange={setEnabled} />
          <label htmlFor="settings-telegram-enabled" className="text-sm font-medium">
            {ru.settings.telegramEnabled}
          </label>
        </div>

        <Field
          label={ru.settings.botToken}
          htmlFor="settings-bot-token"
          hint={telegram.hasBotToken && !clearToken ? ru.settings.botTokenHint : undefined}
        >
          <Input
            id="settings-bot-token"
            type="password"
            autoComplete="off"
            value={botToken}
            onChange={(event) => {
              setBotToken(event.target.value);
              if (event.target.value !== '') setClearToken(false);
            }}
            placeholder={
              telegram.hasBotToken && !clearToken
                ? formatTemplate(ru.settings.botTokenSaved, { mask: telegram.botToken })
                : ru.settings.botTokenPlaceholder
            }
          />
          {telegram.hasBotToken && (
            <button
              type="button"
              onClick={() => {
                setClearToken(!clearToken);
                setBotToken('');
              }}
              className="mt-1.5 text-xs font-medium text-destructive hover:underline"
            >
              {clearToken ? ru.common.cancel : ru.settings.botTokenClear}
            </button>
          )}
        </Field>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={ru.settings.chatId} htmlFor="settings-chat-id" hint={ru.settings.chatIdHint}>
            <Input
              id="settings-chat-id"
              value={chatId}
              onChange={(event) => setChatId(event.target.value)}
              placeholder={ru.settings.chatIdPlaceholder}
              maxLength={64}
            />
          </Field>
          <Field label={ru.settings.proxy} htmlFor="settings-proxy" hint={ru.settings.proxyHint}>
            <Input
              id="settings-proxy"
              value={proxyUrl}
              onChange={(event) => setProxyUrl(event.target.value)}
              placeholder={ru.settings.proxyPlaceholder}
              maxLength={500}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex items-center gap-3">
            <Switch id="settings-daily-briefing" checked={dailyBriefing} onCheckedChange={setDailyBriefing} />
            <label htmlFor="settings-daily-briefing" className="text-sm">
              {ru.settings.dailyBriefing}
            </label>
          </div>
          <Field label={ru.settings.briefingTime} htmlFor="settings-briefing-time">
            <TimeField
              id="settings-briefing-time"
              ariaLabel={ru.settings.briefingTime}
              value={briefingTime}
              onChange={setBriefingTime}
              clearable={false}
            />
          </Field>
          <div className="flex items-center gap-3">
            <Switch id="settings-remind-events" checked={remindEvents} onCheckedChange={setRemindEvents} />
            <label htmlFor="settings-remind-events" className="text-sm">
              {ru.settings.remindEvents}
            </label>
          </div>
          <div className="flex items-center gap-3">
            <Switch id="settings-remind-tasks" checked={remindTasks} onCheckedChange={setRemindTasks} />
            <label htmlFor="settings-remind-tasks" className="text-sm">
              {ru.settings.remindTasks}
            </label>
          </div>
        </div>

        <BrowserNotifications />
      </form>
    </Section>
  );
}

// --- Ассистент (LLM) ---------------------------------------------------------

const PROVIDER_OPTIONS = LLM_PRESETS.map((preset) => ({ value: preset.id, label: preset.label }));

function LlmSection({ settings }: { settings: SettingsView }) {
  const llm = settings.llm;
  const save = useUpdateSettings(true);
  const test = useLlmTest();
  const [provider, setProvider] = useState(llm.provider);
  const [baseUrl, setBaseUrl] = useState(llm.baseUrl);
  const [model, setModel] = useState(llm.model);
  const [apiKey, setApiKey] = useState('');
  const [clearKey, setClearKey] = useState(false);
  const [systemPrompt, setSystemPrompt] = useState(llm.systemPrompt);
  const [temperature, setTemperature] = useState(String(llm.temperature));

  const tempValue = Number(temperature.replace(',', '.'));
  const tempInvalid = temperature.trim() === '' || Number.isNaN(tempValue) || tempValue < 0 || tempValue > 2;
  const keyChanged = apiKey.trim() !== '' || clearKey;
  const dirty =
    keyChanged ||
    provider !== llm.provider ||
    baseUrl.trim() !== llm.baseUrl ||
    model.trim() !== llm.model ||
    systemPrompt !== llm.systemPrompt ||
    (!tempInvalid && tempValue !== llm.temperature);

  const preset = LLM_PRESETS.find((item) => item.id === provider);

  const onProvider = (id: string) => {
    setProvider(id);
    const next = LLM_PRESETS.find((item) => item.id === id);
    if (next && next.baseUrl !== '') setBaseUrl(next.baseUrl);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (tempInvalid) return;
    const keyPatch = apiKey.trim() !== '' ? { apiKey: apiKey.trim() } : clearKey ? { apiKey: '' } : {};
    save.mutate(
      {
        llm: {
          provider,
          baseUrl: baseUrl.trim(),
          model: model.trim(),
          systemPrompt,
          temperature: tempValue,
          ...keyPatch,
        },
      },
      {
        onSuccess: () => {
          setApiKey('');
          setClearKey(false);
          toast.success(ru.settings.saved);
        },
      },
    );
  };

  const runTest = () => {
    test.mutate(
      {
        provider,
        baseUrl: baseUrl.trim(),
        model: model.trim(),
        ...(apiKey.trim() !== '' ? { apiKey: apiKey.trim() } : clearKey ? { apiKey: '' } : {}),
      },
      {
        onSuccess: () => toast.success(ru.settings.llmTestOk),
        onError: (error) => toast.error(errorMessage(error)),
      },
    );
  };

  return (
    <Section
      title={
        <span className="inline-flex items-center gap-2">
          <Bot size={17} />
          {ru.settings.llm}
        </span>
      }
      hint={ru.settings.llmHint}
      footer={
        <>
          <Button type="submit" form="settings-llm" disabled={!dirty || tempInvalid || save.isPending}>
            {ru.common.save}
          </Button>
          <Button
            variant="outline"
            type="button"
            onClick={runTest}
            disabled={test.isPending || tempInvalid || baseUrl.trim() === '' || model.trim() === ''}
          >
            {test.isPending ? <Spinner /> : <Plug size={15} />}
            {test.isPending ? ru.settings.llmTesting : ru.settings.llmTestButton}
          </Button>
          {save.isError && <SaveError error={save.error} />}
          {test.isError && <SaveError error={test.error} />}
        </>
      }
    >
      <form id="settings-llm" onSubmit={submit} className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={ru.settings.llmProvider} htmlFor="settings-llm-provider" hint={preset?.hint}>
            <SimpleSelect id="settings-llm-provider" value={provider} onValueChange={onProvider} options={PROVIDER_OPTIONS} />
          </Field>
          <Field label={ru.settings.llmBaseUrl} htmlFor="settings-llm-base">
            <Input
              id="settings-llm-base"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="https://api.openai.com/v1"
              maxLength={500}
            />
          </Field>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={ru.settings.llmModel} htmlFor="settings-llm-model">
            <Input
              id="settings-llm-model"
              value={model}
              onChange={(event) => setModel(event.target.value)}
              placeholder={ru.settings.llmModelPlaceholder}
              maxLength={200}
            />
          </Field>
          <Field
            label={ru.settings.llmApiKey}
            htmlFor="settings-llm-key"
            hint={llm.hasApiKey && !clearKey ? ru.settings.llmApiKeyHint : undefined}
          >
            <Input
              id="settings-llm-key"
              type="password"
              autoComplete="off"
              value={apiKey}
              onChange={(event) => {
                setApiKey(event.target.value);
                if (event.target.value !== '') setClearKey(false);
              }}
              placeholder={
                llm.hasApiKey && !clearKey
                  ? formatTemplate(ru.settings.llmApiKeySaved, { mask: llm.apiKey })
                  : ru.settings.llmApiKeyPlaceholder
              }
              maxLength={1000}
            />
            {llm.hasApiKey && (
              <button
                type="button"
                onClick={() => {
                  setClearKey(!clearKey);
                  setApiKey('');
                }}
                className="mt-1.5 text-xs font-medium text-destructive hover:underline"
              >
                {clearKey ? ru.common.cancel : ru.settings.llmApiKeyClear}
              </button>
            )}
          </Field>
        </div>

        <Field label={ru.settings.llmPrompt} htmlFor="settings-llm-prompt">
          <Textarea
            id="settings-llm-prompt"
            value={systemPrompt}
            onChange={(event) => setSystemPrompt(event.target.value)}
            rows={4}
            maxLength={8000}
          />
        </Field>

        <Field label={ru.settings.llmTemperature} htmlFor="settings-llm-temperature" hint={ru.settings.llmTemperatureHint}>
          <NumberStepper
            id="settings-llm-temperature"
            ariaLabel={ru.settings.llmTemperature}
            value={temperature}
            onChange={setTemperature}
            min={0}
            max={2}
            step={0.1}
            decimal
            invalid={tempInvalid}
            className="w-32"
          />
        </Field>
      </form>
    </Section>
  );
}

// --- Страница ----------------------------------------------------------------

export function SettingsPage() {
  const settings = useSettings();

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={ru.settings.title} />
      {settings.isPending ? (
        <Spinner className="m-8" />
      ) : settings.isError ? (
        <p className={SAVE_ERROR_CLASS}>{errorMessage(settings.error)}</p>
      ) : (
        <div className="space-y-6">
          <GeneralSection settings={settings.data} />
          <WorkSection settings={settings.data} />
          <TelegramSection settings={settings.data} />
          <LlmSection settings={settings.data} />
          <AppearanceSection />
          <DataSection />
        </div>
      )}
    </div>
  );
}

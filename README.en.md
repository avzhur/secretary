# Секретарь (Secretary)

[Русский](README.md) | **English**

A personal secretary and organizer: calendar, tasks, projects, meetings, notes, habits, weather, and an assistant powered by a large language model. It runs on your computer as a web application: a Node.js server, a browser interface, and data stored in SQLite on disk. The interface is in Russian.

![Today screen](docs/screenshots/today.png)

> **Status:** work in progress. What is done and what is left is in [docs/ROADMAP.md](docs/ROADMAP.md) (in Russian); the work log is in [docs/DEVLOG.md](docs/DEVLOG.md).

## Screenshots

| Tasks | Calendar |
|---|---|
| ![Tasks](docs/screenshots/tasks.png) | ![Calendar](docs/screenshots/calendar.png) |
| **Notes** | **Projects** |
| ![Notes](docs/screenshots/notes.png) | ![Projects](docs/screenshots/projects.png) |

**Week planner** — auto-scheduling tasks into free hours:

![Week planner](docs/screenshots/planner.png)

## Documentation

| File | Contents |
|---|---|
| [docs/PROJECT.md](docs/PROJECT.md) | Project design: goals, architecture, structure, data model, development rules |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Development milestones: six stages with detailed checklists and status |
| [docs/DEVLOG.md](docs/DEVLOG.md) | Daily work log: what was done, which defects were found and fixed |

## Requirements

- Node.js 22.13 or newer (the built-in `node:sqlite` module is required). Tested on Node.js 24.22.1.
- npm with access to the registry — for the initial dependency installation.
- Internet access is needed only for weather (Open-Meteo) and for the features you enable yourself: the assistant and Telegram.

## Running

```bash
npm install        # once
npm run dev        # development: interface on http://localhost:5173, API on :3000
npm run build      # build the interface and the server
npm start          # ready-to-use app: http://127.0.0.1:3000
```

No terminal needed either: `scripts\start.cmd` starts the server (if port 3000 is busy, it picks the first free one from 3000–3099) and opens the app in the browser; `scripts\stop.cmd` stops the server.

The server accepts connections from this computer only (`127.0.0.1`).

## Checks

```bash
npm run typecheck  # TypeScript types
npm run lint       # ESLint
npm test           # Vitest
```

## Data

Everything is stored locally in the `data/` folder (not tracked by git):

| Path | Contents |
|---|---|
| `data/secretary.db` | SQLite database |
| `data/backups/` | Backups (the latest 14 are kept) |
| `data/logs/` | Daily logs `app-YYYY-MM-DD.log` |

Deleted tasks, meetings, notes, projects, and habits stay in the trash for 30 days and are then removed permanently.

## Settings

Everything is configured on the «Настройки» (Settings) page inside the app:

- **Name, city** — for the greeting and weather. The city is chosen via search.
- **Working hours** — used for automatic task scheduling.
- **Assistant** — provider (OpenAI, DeepSeek, OpenRouter, Z.ai/GLM, Qwen, Ollama, LM Studio, or any other OpenAI-compatible one), URL, key, and model. The key is stored on the server only and is masked in the interface. The assistant sends your schedule and tasks to the provider — the settings page says so.
- **Telegram** — a bot token from [@BotFather](https://t.me/BotFather) and a chat_id. The bot delivers reminders and the morning briefing.

Without an assistant key and without Telegram the app works fully — only those two features are disabled.

## Features

A brief overview; readiness markers are in [docs/ROADMAP.md](docs/ROADMAP.md).

- **Today** — the main screen: weather, briefing, agenda, overdue tasks, habits, pinned notes.
- **Tasks** — list, Eisenhower matrix, and kanban views; subtasks, priorities, due dates, time blocks (including those crossing midnight), recurrence (a recurring task has "Start from" and "Repeat until"; the time-block date follows the recurrence). In the task dialog, "Save" applies the changes and "Close" cancels them. Dates, times, and numeric estimates are entered via unified app-styled fields (calendar, hour and minute pickers, steppers).
- **Projects** — cards with progress and days until the deadline, drag-and-drop reordering, a task board, and an archive.
- **Meetings** — upcoming and past, agenda, participants, location, call link, meeting notes, and minutes.
- **Calendar** — month, two weeks, week, day, and agenda views (the selected view is remembered); events, tasks with a due date and time block (subtasks are not shown); drag-and-drop; recurring events and tasks; `.ics` export and import.
- **Notes** — Markdown editor, linking to a project (chosen in the editor and in the draft, the project is shown in lists like for tasks), `[[ links ]]` between notes, tags, backlinks, an "Inbox" toggle for triage (enabled by default for a new note without a project, same as for tasks); a new note is created from the draft with the "Create" and "Cancel" buttons. The "To tasks" button creates tasks from open checklist items (or one task from the heading and text), inheriting the note's project and tags; pressing it again does not create duplicates.
- **Habits, Pomodoro, weekly review, and weekly auto-scheduling.** In the weekly review, inbox tasks and notes are triaged as separate items, and from the adjacent sections you can jump back to the same review with one click. When creating a habit, the emoji is picked from a themed set or typed manually.
- **Quick add** with Russian-language input parsing: «встреча с Иваном завтра в 15:00», «сдать отчёт до пятницы !срочно #Работа» ("meeting with Ivan tomorrow at 15:00", "submit the report by Friday !urgent #Work").
- **Assistant** — works with tasks, meetings, notes, and projects through tools. It cannot delete data.

## Weather source

Forecast data by [Open-Meteo](https://open-meteo.com/) (CC BY 4.0 license, free for non-commercial use).

## License

[MIT](LICENSE) © 2026 avzhur.

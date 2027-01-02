# Workflow AI · five phases

Workflow AI turns a study goal into a reviewable set of tasks and calendar blocks. All five phases work with the built-in planner. An optional AI provider can suggest task descriptions and durations.

## Phases

| Phase | Capability |
| --- | --- |
| 1 · Foundation | Validate goals, course ownership, deadlines and study limits. Use a built-in template or optional AI suggestions. |
| 2 · Study planner | Propose blocks within study hours, around calendar events and recurring classes. Review and edit tasks and blocks before saving. |
| 3 · Reusable workflows | Start from exam revision, assignment preparation, daily study or weekly review presets. Edit the goal, course and timing before generating. |
| 4 · Adaptive planning | Open a saved workflow and preview new blocks for unfinished work. Existing future blocks are preserved. Review, edit or exclude proposed blocks before saving. |
| 5 · Dashboard and history | View task completion, upcoming blocks and past blocks on unfinished tasks. Archive or restore workflows and inspect recorded changes. |

## Using the planner

1. Open **Workflow AI** in the workspace sidebar.
2. Choose a template or enter a goal, plan type, optional course, deadline and daily study minutes.
3. Optionally select **Use AI to suggest tasks** when a provider is configured.
4. Generate the plan. Edit task titles, durations, priorities and block times. Uncheck blocks you do not want to schedule.
5. Select **Save approved plan**. The workflow appears in history.
6. Open **View workflow** to see progress. Update task status in Tasks and log focus time as usual.
7. To adjust the schedule, choose a deadline and select **Preview adjustments**. Review the proposal and save only the changes you want. Archive or restore from the detail page.

Deadlines must be within the next 30 days. Daily study time is 30–240 minutes. Blocks are 5–45 minutes, within the profile's study hours, before the deadline and free of calendar conflicts. Generated blocks include breaks. Unscheduled work may remain when there is insufficient time. Dates use the profile's local wall time.

Replanning uses task duration minus logged actual minutes and existing future workflow blocks. Completed tasks are excluded. Past blocks remain in the calendar and do not count as future time. Saving a replan updates deadlines on unfinished workflow tasks and adds selected blocks. It does not remove existing blocks. The app does not automatically change schedules in the background. Archive affects workflow history and prevents replanning until restored; it leaves tasks and calendar entries intact.

## AI configuration and privacy

The built-in templates work without an API key. Optional AI uses the existing `AI_API_KEY`, `AI_BASE_URL` and `AI_MODEL` server settings. Only the entered goal, type, deadline and daily minutes are sent to the configured provider for this feature. Requests may incur provider charges. If the provider fails or returns an invalid plan, the app displays a notice and uses a template.

## Implementation and operations

- `workflow_ai.py` validates requests, generates tasks and schedules blocks around calendar events.
- `workflow_runs.py` tracks saved workflows, progress and reviewable recovery proposals.
- `POST /api/workflow/preview` and `POST /api/workflow/replan/preview` do not save changes.
- `POST /api/workflow/apply` and `POST /api/workflow/replan/apply` validate and save atomically. Per-user request keys protect retries.
- `GET /api/workflow/runs` and `GET /api/workflow/runs/<id>` return only the signed-in user's workflows. `POST /api/workflow/archive` changes archive status.
- Migrations 008 and 009 add retry keys and workflow history. Back up the database before upgrading. Plans saved before 1.5.0 are not retroactively added to history.

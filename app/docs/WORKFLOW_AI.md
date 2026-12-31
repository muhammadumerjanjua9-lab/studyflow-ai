# Workflow AI · foundation and study planner

Workflow AI turns an exam, assignment or general study goal into an editable set of tasks and calendar blocks. Students review the proposal before saving. Generating a proposal does not change the workspace.

## Using the planner

1. Open **Workflow AI** in the workspace sidebar.
2. Enter a goal, plan type, optional course, deadline and daily study minutes.
3. Optionally enable **Use AI to suggest tasks** if the server has an AI provider configured.
4. Generate the plan. Review task titles, durations, priorities and proposed study blocks. Adjust times or uncheck blocks.
5. Select **Save approved plan**. Tasks and selected blocks are saved together.

The deadline must be in the next 30 days. Daily study time is limited to 30–240 minutes. Blocks are 5–45 minutes, within the study hours in Settings, before the deadline and free of existing calendar conflicts. Generated blocks include breaks. Tasks that cannot be fully scheduled remain in the plan with their unscheduled minutes shown. Dates use the profile's local time.

## AI configuration and privacy

The built-in templates work without an API key. Optional AI uses the existing `AI_API_KEY`, `AI_BASE_URL` and `AI_MODEL` server settings. Only the entered goal, type, deadline and daily minutes are sent to the configured provider. Requests may incur provider charges. If the provider fails or returns an invalid plan, the app displays a notice and uses a template.

## Implementation

- `workflow_ai.py` validates requests, builds templates, schedules around existing recurring events and validates edits.
- `POST /api/workflow/preview` returns a proposal without saving tasks or events.
- `POST /api/workflow/apply` validates the reviewed plan and saves it in one transaction. A per-user request key prevents duplicate saves on retry.
- Migration 008 adds the save-key table. Back up the database before upgrading, run migrations with the production database path, and reload the web app.

The first two Workflow AI phases are included. Reusable automated workflows, adaptive replanning and a workflow history dashboard remain future work.

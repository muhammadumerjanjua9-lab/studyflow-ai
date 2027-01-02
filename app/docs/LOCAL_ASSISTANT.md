# StudyFlow Local Assistant

StudyFlow includes a small supervised multinomial Naive Bayes intent classifier. It runs on the Python server with the standard library. It classifies English requests into planning, tasks, calendar, focus, habits, progress, courses, help or outside scope. A separate response layer reads the signed-in user's workspace and formats the results. Starter plans are predefined suggestions that students can review before saving.

This model is an intent classifier. It is not a generative language model and cannot answer arbitrary subject questions, reason about uploaded notes or learn automatically from conversations. For open-ended generation, the existing optional hosted provider remains available.

## Use

Open **AI assistant** and ask a question such as “Show my unfinished tasks”, “Show my calendar”, or “Create a study plan for my exam”. Local is the default and requires no API key. The dashboard's AI brief also uses local mode. Unsupported requests receive a description of supported features.

Local inference runs on the server and does not send the prompt or workspace to an external AI provider. As with the existing assistant, prompts and responses are stored in the signed-in user's interaction history. The optional **Hosted AI provider** selection sends the prompt and selected workspace context to the configured provider and may incur charges. Workflow AI's optional hosted suggestions and weekly hosted reflections retain their existing configuration.

## Training and evaluation

The curated English examples in `app/training/assistant_examples.json` were written for this project. They contain no student records. Each intent has 12 training phrases and 3 held-out phrases. The trainer learns token and adjacent-token counts with additive smoothing. The saved artifact is `app/models/assistant_intents.json`.

From the repository root

```sh
python3 app/train_assistant.py --evaluate-only
python3 app/train_assistant.py
python3 -m unittest discover -s app/tests -v
```

The first command evaluates the committed artifact. The second rebuilds it from the training split and reports held-out results. Review the changed artifact before committing. Add representative, consented and de-identified examples to the training and separate evaluation splits when expanding coverage. Never train on private student records without authorization.

The initial held-out set contains 27 short, curated phrases. Its score is a smoke check, and is too small and similar to the training examples to establish real-world accuracy. Model confidence is a relative Naive Bayes score and is not calibrated. Unrecognized vocabulary and low-confidence predictions fall back to a help message. Review real, consented evaluation examples and measure errors before expanding the assistant.

## Operations

No new database migration, dependency or secret is needed. Deploy the model JSON and Python modules with the app and reload the web application. The artifact is loaded once per worker. Retraining is an offline command and requires a worker reload to use the new artifact. The local assistant only reads workspace records and saves conversation history. Task suggestions require explicit review to create tasks.

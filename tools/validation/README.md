# Validation on real issue histories

Offline checks of the delay-risk pipeline and the early-warning rules on real
work, using public Jira servers. The app does not use these scripts; they
are included so you can check how the published results were produced.

## Data

Due-dated issues and their change history from the public Jira servers that
make up the Public Jira Dataset (Montgomery, Lüders & Maalej, "An Alternative
Issue Tracking Dataset of Public Jira Repositories", MSR 2022; dataset
CC BY 4.0). The dataset itself is a single 5.8 GB MongoDB dump with no way to
download only due-dated issues, so the same sources were queried directly for
`duedate is not EMPTY`. Of its 16 servers, four still answer anonymous search:

| Source | Due-dated issues |
|---|---|
| Apache | 8,780 |
| Atlassian (Jira's own tracker) | 3,499 |
| MariaDB | 568 |
| MongoDB | 439 |

Only timestamps, statuses, priorities and counts are kept; titles,
descriptions and comment texts are dropped, and people are replaced by salted
hashes whose salt is never stored. Fetched on 2026-11-29.

## Method

1. `fetch_jira.py` downloads the issues (one request per second).
2. `jira-to-rows.ts` rebuilds each issue's history from its changelog (status,
   due date, assignee, priority, comments) as TaskFlow task events, then builds
   training rows with the product's own feature and label code. Each Jira
   project is one workspace.
3. `evaluate.py` runs the unchanged training pipeline and promotion gate:
   - **production**: projects passing the product's readiness checks, default settings;
   - **research**: projects (and each source pooled) with at least 150 labelled
     tasks, with the last quarter of tasks as the test period instead of 30
     days. All gates are unchanged.
4. `warning_lift.py` measures each early-warning rule: the share of tasks that
   ended late when the rule fires versus when it does not.

```
python3 -I fetch_jira.py <data_dir>
cd ../../backend && npx ts-node --transpile-only -P tsconfig.json ../tools/validation/jira-to-rows.ts <data_dir>
python3 -I warning_lift.py <data_dir>
<ml-service venv>/bin/python -I evaluate.py <data_dir>
```

## Results (2026-11-29)

**Readiness.** 354 projects; none passes the product's readiness checks. Open
source projects set due dates rarely: the largest project has 1,395 due-dated
issues over ten years, and none comes close to 250 due-dated tasks in 30 days.
A team like these would see "collecting data" and never a prediction.

**Model (research setting).** 13 projects and 4 pooled sources were evaluated;
no candidate was promoted.

- In 5 projects the model's PR-AUC was above both baselines (MariaDB MDEV 0.88
  vs 0.80, MongoDB SERVER 0.95 vs 0.79, Apache MNEMONIC 0.77 vs 0.73, Apache
  AMBARI 0.67 vs 0.57, Confluence Cloud 0.55 vs 0.51), but the gain was not
  confirmed by the bootstrap interval, or calibration failed.
- In 3 projects (Jira Align, Jira Cloud, Migration) the model was worse than
  logistic regression and was rejected.
- 5 projects and 2 pooled sources had too few tasks left after the leak-free
  split (tasks that straddle a period boundary are dropped).

The data is unlike a working team's: 71% of due-dated issues ended late (10% to 100% by project),
due dates are often aspirational, and some projects contain bulk migrations
(Apache IVY: 342 issues given the same due date and closed on the same day).
So these results neither show nor rule out accuracy for a commercial team.
What they do show: on real, noisy data the gate refused every model it could
not confirm, so no unverified prediction would have been shown.

**Early warnings.** 447,955 daily snapshots of 9,202 issues; 71.4% late overall.

| Rule | Fires | Late when it fires | Otherwise | Decision |
|---|---|---|---|---|
| Not started, due within 48 h | 2.1% | 86.4% | 71.1% | kept |
| Unassigned, due within 72 h | 0.9% | 92.6% | 71.2% | kept |
| No updates for 7 days | 84.0% | 73.8% | 59.2% | kept (open-source issues are idle by nature; in an active team this fires far less) |
| In review for 10 days (5 days: 75.9% vs 71.4%) | 1.6% | 79.5% | 71.3% | threshold raised from 5 to 10 days |
| Due date moved later 2+ times | 3.1% | 67.0% | 71.6% | removed: no association |
| Assignee has 10+ open tasks | 35.7% | 70.4% | 72.0% | removed: no association, fires too often |

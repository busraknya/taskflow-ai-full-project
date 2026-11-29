"""
Runs the unchanged ML training pipeline on rows built by jira-to-rows.ts.

  production: projects that pass the product's readiness checks, default
              TrainingConfig (exactly what a workspace would get).
  research:   each project, and each source pooled, with at least
              --min-tasks labelled tasks; the test period is the last quarter
              of the history instead of 30 days. Every promotion gate is
              unchanged. This asks "do the features carry signal on real
              work?"; it is not how the product decides.

    ml-service/.venv/bin/python -I evaluate.py <data_dir> [--min-tasks 150]
"""
import argparse, json, os, sys
from collections import defaultdict
from datetime import datetime

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "ml-service"))
os.environ.setdefault("ML_SERVICE_TOKEN", "validation-only-" + "x" * 32)
import main  # noqa: E402
from training.config import TrainingConfig  # noqa: E402
from training.pipeline import train_workspace_model  # noqa: E402


def test_days_for_last_quarter(rows):
    """Days that put the last quarter of tasks (by first snapshot) in the test period."""
    first = {}
    for r in rows:
        t = datetime.fromisoformat(r["asOf"].replace("Z", "+00:00"))
        first[r["taskId"]] = min(first.get(r["taskId"], t), t)
    starts = sorted(first.values())
    cutoff = starts[int(len(starts) * 0.75)]
    end = max(datetime.fromisoformat(r["asOf"].replace("Z", "+00:00")) for r in rows)
    return max(30, (end - cutoff).days + 1)


def run(name, rows, config, mode):
    tasks = {r["taskId"] for r in rows}
    late_share = sum(r["label"] for r in rows) / len(rows)
    try:
        report, _ = train_workspace_model(rows, name, main.FEATURE_NAMES, main.FEATURE_SPEC_VERSION, "validation", config=config)
    except Exception as e:  # too little data in a split, etc.
        return {"name": name, "mode": mode, "tasks": len(tasks), "decision": "error", "reasons": [str(e)[:160]]}
    metrics = report.get("metrics", {})
    return {
        "name": name, "mode": mode, "tasks": len(tasks), "rows": len(rows),
        "lateShare": round(late_share, 3), "testDays": config.test_days,
        "decision": report["decision"],
        "failedGates": [g["name"] for g in report.get("gates", []) if not g["passed"]],
        "reasons": report.get("reasons", [])[:3],
        "prAuc": {k: round(v["prAuc"], 3) for k, v in metrics.items() if "prAuc" in v},
        "ece": {k: round(v["ece"], 3) for k, v in metrics.items() if "ece" in v},
        "topFeatures": list(report.get("featureImportance", {}))[:5],
    }


def main_cli():
    parser = argparse.ArgumentParser()
    parser.add_argument("data_dir")
    parser.add_argument("--min-tasks", type=int, default=150)
    args = parser.parse_args()
    projects = {p["name"]: p for p in json.load(open(os.path.join(args.data_dir, "projects.json")))}
    rows_dir = os.path.join(args.data_dir, "rows")
    by_source = defaultdict(list)
    results = []
    for file in sorted(os.listdir(rows_dir)):
        name = file[:-5]
        rows = json.load(open(os.path.join(rows_dir, file)))
        by_source[name.split("-")[0]].extend(rows)
        if projects[name]["productionReady"]:
            results.append(run(name, rows, TrainingConfig(), "production"))
        if projects[name]["labelledTasks"] >= args.min_tasks:
            results.append(run(name, rows, TrainingConfig(test_days=test_days_for_last_quarter(rows)), "research"))
    for source, rows in by_source.items():
        if len({r["taskId"] for r in rows}) >= args.min_tasks:
            results.append(run(f"{source} (all projects)", rows, TrainingConfig(test_days=test_days_for_last_quarter(rows)), "research-pooled"))
    json.dump(results, open(os.path.join(args.data_dir, "results.json"), "w"), indent=1)
    for r in results:
        print(json.dumps(r))


if __name__ == "__main__":
    main_cli()

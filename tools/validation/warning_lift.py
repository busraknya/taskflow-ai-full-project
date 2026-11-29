"""
How informative is each early-warning rule on real data? For every rule and
candidate threshold: how often it fires, the late share when it fires, and
the lift over the late share when it does not. Uses the rows written by
jira-to-rows.ts (one row per open task per day, label = late at deadline).

    python3 -I warning_lift.py <data_dir>
"""
import json, os, sys

RULES = {
    "not started, due within H hours": (lambda f, h: f["status_todo"] == 1 and f["hours_to_deadline"] <= h, [24, 48, 72, 120]),
    "unassigned, due within H hours": (lambda f, h: f["has_assignee"] == 0 and f["hours_to_deadline"] <= h, [48, 72, 120]),
    "no updates for H hours": (lambda f, h: f["hours_since_last_event"] >= h, [72, 168, 336]),
    "in review for H hours": (lambda f, h: f["status_in_review"] == 1 and f["hours_in_status"] >= h, [72, 120, 240]),
    "postponed at least N times": (lambda f, n: f["postpone_count"] >= n, [1, 2, 3]),
    "assignee has N+ open tasks": (lambda f, n: f["has_assignee"] == 1 and f["assignee_open_tasks"] >= n, [5, 10, 20]),
}

rows = []
rows_dir = os.path.join(sys.argv[1], "rows")
for file in os.listdir(rows_dir):
    rows.extend(json.load(open(os.path.join(rows_dir, file))))
base = sum(r["label"] for r in rows) / len(rows)
print(f"rows={len(rows)} tasks={len({r['taskId'] for r in rows})} late share={base:.3f}\n")
out = []
for name, (rule, thresholds) in RULES.items():
    for t in thresholds:
        hit = [r["label"] for r in rows if rule(r["features"], t)]
        miss = [r["label"] for r in rows if not rule(r["features"], t)]
        if not hit or not miss:
            continue
        p_hit, p_miss = sum(hit) / len(hit), sum(miss) / len(miss)
        out.append({"rule": name, "threshold": t, "fires": round(len(hit) / len(rows), 3),
                    "lateWhenFires": round(p_hit, 3), "lateOtherwise": round(p_miss, 3), "lift": round(p_hit / p_miss, 2) if p_miss else None})
        print(f"{name:34} {t:>4}  fires {len(hit)/len(rows):6.1%}  late {p_hit:6.1%} vs {p_miss:6.1%}  lift {p_hit/p_miss if p_miss else float('nan'):.2f}")
json.dump({"lateShare": base, "rules": out}, open(os.path.join(sys.argv[1], "warning_lift.json"), "w"), indent=1)

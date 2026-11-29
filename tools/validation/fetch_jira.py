"""
Downloads due-dated issues and their change history from public Jira servers
(the sources of the Public Jira Dataset, Montgomery, Lüders & Maalej, MSR 2022)
for offline validation of the delay-risk pipeline. Not part of the product.

Privacy: only timestamps, statuses, priorities and counts are kept. Titles,
descriptions and comment texts are dropped; people are replaced by salted
hashes, and the salt is never stored, so the mapping cannot be reversed.
Polite: one request per second.

    python3 -I fetch_jira.py <out_dir> [source ...]
"""
import gzip, hashlib, json, os, secrets, sys, time, urllib.parse, urllib.request

SOURCES = {
    "apache": "https://issues.apache.org/jira",
    "jira": "https://jira.atlassian.com",
    "mariadb": "https://jira.mariadb.org",
    "mongodb": "https://jira.mongodb.org",
}
FIELDS = "project,created,duedate,status,resolutiondate,assignee,priority,comment"
TRACKED = {"status", "duedate", "assignee", "priority", "resolution"}
SALT = secrets.token_bytes(16)


def person(value):
    return hashlib.sha256(SALT + value.encode()).hexdigest()[:12] if value else None


def get(url):
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "dataset-research-client"})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.load(r)
        except Exception as e:  # network hiccups: back off and retry
            print(f"  retry {attempt + 1}: {str(e)[:80]}", flush=True)
            time.sleep(10 * (attempt + 1))
    raise RuntimeError(f"giving up on {url}")


def slim(issue):
    f = issue["fields"]
    history = []
    for h in (issue.get("changelog") or {}).get("histories", []):
        for item in h.get("items", []):
            field = item.get("field")
            if field not in TRACKED:
                continue
            old, new = item.get("fromString"), item.get("toString")
            if field == "assignee":
                old, new = person(item.get("from")), person(item.get("to"))
            elif field == "duedate":
                old, new = item.get("from"), item.get("to")
            history.append({"at": h["created"], "field": field, "from": old, "to": new})
    comments = (f.get("comment") or {}).get("comments", [])
    return {
        "project": f["project"]["key"],
        "issue": person(issue["key"]),
        "created": f["created"],
        "duedate": f.get("duedate"),
        "status": (f.get("status") or {}).get("statusCategory", {}).get("key"),
        "statusName": (f.get("status") or {}).get("name"),
        "resolutiondate": f.get("resolutiondate"),
        "assignee": person((f.get("assignee") or {}).get("key") or (f.get("assignee") or {}).get("name")),
        "priority": (f.get("priority") or {}).get("name"),
        "commentTimes": [c["created"] for c in comments],
        "commentTotal": (f.get("comment") or {}).get("total", len(comments)),
        "history": history,
    }


def fetch(name, base, out_dir):
    path = os.path.join(out_dir, f"{name}.jsonl.gz")
    start, total, written = 0, None, 0
    with gzip.open(path, "wt") as out:
        while total is None or start < total:
            q = urllib.parse.urlencode({"jql": "duedate is not EMPTY ORDER BY key", "startAt": start,
                                        "maxResults": 100, "fields": FIELDS, "expand": "changelog"})
            page = get(f"{base}/rest/api/2/search?{q}")
            total = page["total"]
            for issue in page["issues"]:
                out.write(json.dumps(slim(issue)) + "\n"); written += 1
            if not page["issues"]:
                break
            start += len(page["issues"])
            print(f"{name}: {start}/{total}", flush=True)
            time.sleep(1)
    print(f"{name}: wrote {written} issues to {path}", flush=True)


if __name__ == "__main__":
    out_dir = sys.argv[1]
    os.makedirs(out_dir, exist_ok=True)
    for name in sys.argv[2:] or SOURCES:
        fetch(name, SOURCES[name], out_dir)

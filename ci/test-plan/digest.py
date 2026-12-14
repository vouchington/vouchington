"""Collect a UTC day's test plan reports and carry forward up to six weeks in one JSONL file."""

from argparse import ArgumentParser
from collections import defaultdict, deque
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, time, timedelta, timezone
from io import BytesIO
import json
import os
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zipfile import ZipFile

REPORT_NAME = "test-plan-report"
DIGEST_NAME = "test-plan-digest"
DAY = timedelta(days=1)
PAGE_SIZE = 100
REQUEST_RESERVE = 10
# Seven days of retained reports at 620 per day need 44 pages. Leave room for growth.
MAX_PAGES = 64
# Workflow runs include repository metadata and can span 35 days, including reruns.
MAX_RUN_PAGES = 400
LISTING_LIMIT = 8 * 1024 * 1024
REPORT_LIMIT = 2 * 1024 * 1024
DIGEST_LIMIT = 256 * 1024 * 1024
# Leave room for the checkpoint header and ZIP overhead.
REPORT_WINDOW_BYTES = 240 * 1024 * 1024


class GitHub:
    def __init__(self, repository, token, api_url):
        self.base_url = f"{api_url}/repos/{repository}/actions"
        self.token = token

    def read(self, path, limit):
        request = Request(
            self.base_url + path,
            headers={
                "Accept": "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
            },
        )
        # Artifact downloads redirect to signed storage URLs. Keep the token on the API request.
        request.add_unredirected_header("Authorization", f"Bearer {self.token}")
        with urlopen(request, timeout=20) as response:
            # Only listings have API headers. Downloads end at signed storage URLs.
            if "?" in path:
                self.remaining = int(response.headers["X-RateLimit-Remaining"])
            content = response.read(limit + 1)
        if len(content) > limit:
            raise ValueError(f"{path} exceeds {limit} bytes")
        return content

    def listing(self, path, **query):
        return json.loads(self.read(f"/{path}?{urlencode(query)}", LISTING_LIMIT))

    def artifacts(self, name, page=1):
        return self.listing("artifacts", name=name, per_page=PAGE_SIZE, page=page)["artifacts"]

    def download(self, artifact_id, limit):
        if type(artifact_id) is not int or artifact_id <= 0:
            raise ValueError("invalid artifact ID")
        return ZipFile(BytesIO(self.read(f"/artifacts/{artifact_id}/zip", limit)))


def report_artifacts(github, start, end):
    matches = {}
    for page in range(1, MAX_PAGES + 1):
        artifacts = github.artifacts(REPORT_NAME, page)
        for artifact in artifacts:
            created = datetime.fromisoformat(artifact["created_at"])
            if created < start:
                return matches.values()
            if created < end:
                matches[artifact["id"]] = artifact
        if len(artifacts) < PAGE_SIZE:
            return matches.values()
    raise ValueError("report listing reached its page limit before the date boundary")


def evidence_pages(github, path, key, limit, **query):
    for page in range(1, limit + 1):
        if github.remaining <= REQUEST_RESERVE:
            raise ValueError("insufficient REST quota to verify test plan report coverage")
        listing = github.listing(path, per_page=PAGE_SIZE, page=page, **query)
        rows = listing[key]
        count = (page - 1) * PAGE_SIZE + len(rows)
        if len(rows) < PAGE_SIZE and count < listing["total_count"]:
            raise ValueError(f"incomplete {key} listing for {path}")
        yield from rows
        if count >= listing["total_count"]:
            return
    raise ValueError(f"{key} listing reached its page limit before verifying coverage")


def adjacent_reports(previous, matches, start, end):
    # The upload step may cross midnight. Keep evidence on either side separate
    # from pending reports so a rerun cannot hide a missing in-window upload.
    adjacent = defaultdict(set)
    with previous.open(f"{DIGEST_NAME}.jsonl") as history:
        history.readline()
        for line in history:
            record = json.loads(line)
            created = datetime.fromisoformat(record["createdAt"])
            if start - DAY <= created < start:
                adjacent[int(record["report"]["run"]["id"])].add(created)
    for item in matches:
        created = datetime.fromisoformat(item["created_at"])
        if created >= end:
            adjacent[item["workflow_run"]["id"]].add(created)
    return adjacent


def verify_report_coverage(github, pending, start, end, adjacent):
    # Run creation can precede upload by a queue delay or a rerun. Scan newest first
    # without a created filter (filtered run searches stop at 1,000 results).
    reports = {item["workflow_run"]["id"]: created for created, _, item in pending}
    runs = evidence_pages(
        github, "workflows/backend-web.yml/runs", "workflow_runs", MAX_RUN_PAGES
    )
    seen = set()
    for run in runs:
        created = datetime.fromisoformat(run["created_at"])
        if created < start - 35 * DAY:
            break
        run_id = run["id"]
        if run_id in seen or created >= end or datetime.fromisoformat(run["updated_at"]) < start:
            continue
        seen.add(run_id)
        if run_id in reports and run["run_attempt"] == 1:
            continue

        # The plan job is conditional. A successful upload, even in a cancelled
        # workflow, needs its own artifact. Reruns can overwrite an earlier upload.
        found_plan = False
        jobs = evidence_pages(github, f"runs/{run_id}/jobs", "jobs", MAX_PAGES, filter="all")
        for job in jobs:
            if job["name"] != "plan":
                continue
            found_plan = True
            if job["conclusion"] == "skipped":
                continue
            uploads = [step for step in job["steps"] if step["name"] == "Upload test plan report"]
            if not uploads and job["conclusion"] == "success":
                raise ValueError(f"missing upload step for workflow run {run_id}")
            for step in uploads:
                if step["conclusion"] != "success":
                    continue
                first = datetime.fromisoformat(step["started_at"])
                last = datetime.fromisoformat(step["completed_at"])
                if last < start or first >= end:
                    continue
                outside = next((t for t in adjacent.get(run_id, ()) if first <= t <= last), None)
                if outside is not None:
                    adjacent[run_id].remove(outside)
                    continue
                report = reports.pop(run_id, None)
                if report is None or not first <= report <= last:
                    raise ValueError(f"missing test plan report for workflow run {run_id}")
        if not found_plan:
            raise ValueError(f"cannot verify test plan report coverage for workflow run {run_id}")
    if reports.keys() - seen:
        raise ValueError("incomplete workflow_runs listing for retained test plan reports")


def download_report(github, artifact):
    with github.download(artifact["id"], REPORT_LIMIT) as archive:
        entry, = archive.infolist()
        if entry.filename != f"{REPORT_NAME}.json" or entry.file_size > REPORT_LIMIT:
            raise ValueError(f"unexpected report archive {artifact['id']}")
        report = json.loads(archive.read(entry))
    if report["run"]["id"] != str(artifact["workflow_run"]["id"]):
        raise ValueError(f"report run ID does not match artifact {artifact['id']}")
    return {
        "createdAt": artifact["created_at"],
        "artifactId": artifact["id"],
        "report": report,
    }


def previous_digest(github, branch, current_run_id):
    runs = github.listing(
        f"workflows/{DIGEST_NAME}.yml/runs", branch=branch, status="success", per_page=10
    )["workflow_runs"]
    run_ids = {run["id"] for run in runs}
    # GitHub marks a rerun in progress, but its previous artifact can still hold unique history.
    run_ids.add(current_run_id)
    for artifact in github.artifacts(DIGEST_NAME):
        if not artifact["expired"] and artifact["workflow_run"]["id"] in run_ids:
            return github.download(artifact["id"], DIGEST_LIMIT)
    return None


def encode_line(value):
    return json.dumps(value, ensure_ascii=True, separators=(",", ":")).encode() + b"\n"


def write_line(output, line):
    output.write(line)
    if output.tell() > DIGEST_LIMIT:
        raise ValueError("combined digest exceeds the size limit")


def collect(github, previous, now, output):
    end = now.replace(hour=0, minute=0, second=0, microsecond=0)
    start = end - DAY
    history_cutoff = end - 42 * DAY
    fetch_start = start
    after_id = 0
    lines = None
    if previous is not None:
        entry, = previous.infolist()
        if entry.filename != f"{DIGEST_NAME}.jsonl" or entry.file_size > DIGEST_LIMIT:
            raise ValueError("unexpected previous digest archive")
        lines = previous.open(entry)
        header = json.loads(lines.readline(REPORT_LIMIT + 1))
        fetch_start = datetime.fromisoformat(header["end"])
        after_id = header.get("afterId", 0)
        if fetch_start > end:
            raise ValueError("previous digest ends after the requested period")
        # Only a partial checkpoint names a known deferred report.
        partial = fetch_start.time() != time.min or "afterId" in header
        if partial and fetch_start <= now - 7 * DAY:
            raise ValueError("previous digest is too old to recover all missing reports")
        start = max(history_cutoff, datetime.fromisoformat(header["start"]))

    header = {"start": start.isoformat(), "end": end.isoformat()}
    artifacts = []
    if fetch_start < end:
        verify = fetch_start <= now - 7 * DAY
        matches = report_artifacts(github, fetch_start, end + DAY if verify else end)
        pending = sorted(
            (datetime.fromisoformat(item["created_at"]), item["id"], item)
            for item in matches
        )
        pending = [row for row in pending if row[0] < end and row[:2] > (fetch_start, after_id)]
        if any(item["expired"] for _, _, item in pending):
            raise ValueError("a pending test plan report expired before collection")
        if verify:
            adjacent = adjacent_reports(previous, matches, fetch_start, end)
            verify_report_coverage(github, pending, fetch_start, end, adjacent)
        # Include the cost of coverage checks in the download budget.
        budget = max(0, github.remaining - REQUEST_RESERVE)
        if len(pending) > budget:
            boundary = pending[budget][0]
            header["end"] = boundary.isoformat()
            # At midnight, zero distinguishes an unsplit deferral from a complete day.
            last_time, last_id = pending[budget - 1][:2] if budget else (fetch_start, after_id)
            if last_time == boundary and last_id:
                header["afterId"] = last_id
            elif boundary.time() == time.min:
                header["afterId"] = 0
            print(f"REST budget limited collection. Deferred {len(pending) - budget} reports from {boundary}")
        artifacts = [item for _, _, item in pending[:budget]]

    # An inclusive start cannot describe a partially retained timestamp.
    window = deque()
    size = 0

    def retain(created, line):
        nonlocal size
        window.append((created, line))
        size += len(line)
        while size > REPORT_WINDOW_BYTES:
            oldest = window[0][0]
            if oldest == created:
                raise ValueError("reports at one timestamp exceed the digest window")
            while window[0][0] == oldest:
                size -= len(window.popleft()[1])
            header["start"] = window[0][0].isoformat()

    history = []
    if lines is not None:
        with lines:
            for line in lines:
                record = json.loads(line)
                created = datetime.fromisoformat(record["createdAt"])
                if created >= start:
                    history.append((created, encode_line(record)))
    # Prior archives may be unordered. New downloads follow sorted pending order.
    history.sort(key=lambda row: row[0])
    carried = len(history)
    for created, line in history:
        retain(created, line)
    history.clear()

    with ThreadPoolExecutor(max_workers=8) as pool:
        added = 0
        for record in pool.map(lambda artifact: download_report(github, artifact), artifacts):
            retain(datetime.fromisoformat(record["createdAt"]), encode_line(record))
            added += 1

    write_line(output, encode_line(header))
    for _, line in window:
        write_line(output, line)
    print(f"Retained {len(window)} of {carried + added} reports including {added} downloads")


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="destination JSONL file")
    args = parser.parse_args()
    github = GitHub(
        os.environ["GITHUB_REPOSITORY"], os.environ["GH_TOKEN"], os.environ["GITHUB_API_URL"]
    )
    previous = previous_digest(
        github, os.environ["GITHUB_REF_NAME"], int(os.environ["GITHUB_RUN_ID"])
    )
    with args.output.open("wb") as output:
        try:
            collect(github, previous, datetime.now(timezone.utc), output)
        finally:
            if previous is not None:
                previous.close()


if __name__ == "__main__":
    main()

"""Fold real queue results into the backend shard's JUnit, timings and LCOV artifacts."""

import json
import os
import sys
from pathlib import Path
from xml.etree import ElementTree

mixed = sys.argv[1] == "1"
report = Path(os.environ["VITEST_JUNIT_OUTPUT_FILE"])
if not Path("queue.junit.xml").is_file():
    raise SystemExit("Missing real GlideMQ Bun JUnit report")
queue = ElementTree.parse("queue.junit.xml").getroot()
merged = ElementTree.parse(report).getroot() if mixed else ElementTree.Element("testsuites")
merged.extend(queue)
for key in ("tests", "failures", "errors", "skipped"):
    merged.set(key, str(sum(int(suite.get(key, "0")) for suite in merged)))
merged.set("time", str(sum(float(suite.get("time", "0")) for suite in merged)))
ElementTree.ElementTree(merged).write(report, encoding="utf-8", xml_declaration=True)

# Failed runs still publish JUnit but have no coverage or timing upload.
if int(merged.get("failures")) or int(merged.get("errors")):
    sys.exit(0)

# Bun's outer suite measures the file including setup. Nested describe blocks overlap.
timings = Path(os.environ["VITEST_TIMINGS_REPORT_FILE"])
data = json.loads(timings.read_text()) if mixed else {"modules": []}
for suite in queue:
    data["modules"].append({
        "moduleId": str(Path(suite.attrib["file"]).resolve()),
        "milliseconds": float(suite.attrib["time"]) * 1000,
    })
timings.write_text(json.dumps(data) + "\n")

if os.environ["VITEST_COVERAGE_ENABLED"] == "true":
    native = Path("coverage-bun/backend-real-glide-mq/lcov.info")
    coverage = Path("coverage/lcov.info")
    if not native.stat().st_size or (mixed and not coverage.stat().st_size):
        raise SystemExit("Missing backend shard coverage")
    coverage.parent.mkdir(exist_ok=True)
    existing = coverage.read_bytes().rstrip() + b"\n" if mixed else b""
    coverage.write_bytes(existing + native.read_bytes().rstrip() + b"\n")

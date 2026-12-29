"""Fold one native project's JUnit, timings and LCOV into a backend shard."""

import json
import os
import shutil
import sys
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree

mixed = sys.argv[1] == "1"
project = sys.argv[2]
report = Path(os.environ["VITEST_JUNIT_OUTPUT_FILE"])
native_report = Path(project.replace("/", "-") + ".junit.xml")
if not native_report.is_file():
    raise SystemExit(f"Missing {project} Bun JUnit report")
native = ElementTree.parse(native_report).getroot()
merged = ElementTree.parse(report).getroot() if mixed else ElementTree.Element("testsuites")
merged.extend(native)
for key in ("tests", "failures", "errors", "skipped"):
    merged.set(key, str(sum(int(suite.get(key, "0")) for suite in merged)))
merged.set("time", str(sum(float(suite.get("time", "0")) for suite in merged)))
ElementTree.ElementTree(merged).write(report, encoding="utf-8", xml_declaration=True)

# Failed runs still publish JUnit but have no coverage or timing upload.
if int(merged.get("failures")) or int(merged.get("errors")):
    sys.exit(1)

# Bun completes files out of order. Match the outer suites only and retain
# multiplicity so a repeated file cannot hide a missing one.
expected = Counter(Path(file).resolve() for file in sys.argv[3:])
reported = Counter(Path(suite.attrib["file"]).resolve() for suite in native)
if not expected or reported != expected:
    missing = sorted(map(str, (expected - reported).elements()))
    extra = sorted(map(str, (reported - expected).elements()))
    raise SystemExit(f"{project} Bun JUnit mismatch: missing {missing}, extra {extra}")

# Bun's outer suite measures the file including setup. Nested describe blocks overlap.
timings = Path(os.environ["VITEST_TIMINGS_REPORT_FILE"])
data = json.loads(timings.read_text()) if mixed else {"modules": []}
for suite in native:
    data["modules"].append({
        "moduleId": str(Path(suite.attrib["file"]).resolve()),
        "milliseconds": float(suite.attrib["time"]) * 1000,
    })
timings.write_text(json.dumps(data) + "\n")

if os.environ["VITEST_COVERAGE_ENABLED"] == "true":
    source = Path("coverage-bun") / project / "lcov.info"
    coverage = Path("coverage/lcov.info")
    if not source.stat().st_size or (mixed and not coverage.stat().st_size):
        raise SystemExit("Missing backend shard coverage")
    coverage.parent.mkdir(exist_ok=True)
    # Append each project once. Earlier reports can be much larger than this one.
    with source.open("rb") as incoming, coverage.open("r+b" if mixed else "wb") as output:
        if mixed:
            output.seek(-1, os.SEEK_END)
            if output.read(1) != b"\n":
                output.write(b"\n")
        shutil.copyfileobj(incoming, output)
        incoming.seek(-1, os.SEEK_END)
        if incoming.read(1) != b"\n":
            output.write(b"\n")

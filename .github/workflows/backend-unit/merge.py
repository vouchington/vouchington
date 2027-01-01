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
budget = project == "backend-platform-stats-cache"
stores = project == "backend-data-stores"
batched = budget or stores
label = "budget" if budget else "store"
directory = Path("coverage-bun") / project
if budget:
    folders = [directory / Path(file).name for file in sys.argv[3:]]
    reports = [folder / "report.junit.xml" for folder in folders]
elif stores:
    # Each shared process writes a numbered directory, including the last
    # partial batch. Validate the combined outer suites against the full plan.
    folders = sorted(directory.iterdir(), key=lambda path: int(path.name))
    reports = [folder / "junit.xml" for folder in folders]
else:
    folders = [directory]
    reports = [Path(project.replace("/", "-") + ".junit.xml")]

native = ElementTree.Element("testsuites")
incomplete = []
for path in reports:
    if not batched and not path.is_file():
        raise SystemExit(f"Missing {project} Bun JUnit report")
    try:
        suites = ElementTree.parse(path).getroot()
    except (FileNotFoundError, ElementTree.ParseError) as error:
        if not batched:
            raise
        # A stopped batch can leave the last file absent or truncated. Publish
        # completed suites before failing the shard, even outside manual trials.
        incomplete.append(f"{path}: {error}")
        continue
    native.extend(suites)
merged = ElementTree.parse(report).getroot() if mixed else ElementTree.Element("testsuites")
merged.extend(native)
for key in ("tests", "failures", "errors", "skipped"):
    merged.set(key, str(sum(int(suite.get(key, "0")) for suite in merged)))
merged.set("time", str(sum(float(suite.get("time", "0")) for suite in merged)))
ElementTree.ElementTree(merged).write(report, encoding="utf-8", xml_declaration=True)

# Failed runs still publish JUnit but have no coverage or timing upload.
if incomplete:
    raise SystemExit(f"Incomplete {label} JUnit reports: " + ", ".join(incomplete))
# Forward-clock continues after failure. Keep cumulative totals in the XML,
# but validate the current project independently and skip CI timing uploads.
diagnostic = os.environ.get("FORWARD_CLOCK_DIAGNOSTIC") == "true"
if diagnostic:
    if any(int(s.get("failures", "0")) or int(s.get("errors", "0")) for s in native):
        sys.exit(1)
elif int(merged.get("failures")) or int(merged.get("errors")):
    sys.exit(1)

# Bun completes files out of order. Match the outer suites only and retain
# multiplicity so a repeated file cannot hide a missing one.
expected = Counter(Path(file).resolve() for file in sys.argv[3:])
reported = Counter(Path(suite.attrib["file"]).resolve() for suite in native)
if batched and any(
    int(suite.get("tests", "0")) <= 0 or suite.get("skipped") != "0" for suite in native
):
    raise SystemExit(f"Expected nonempty {label} suites without skipped tests")
if not expected or reported != expected:
    missing = sorted(map(str, (expected - reported).elements()))
    extra = sorted(map(str, (reported - expected).elements()))
    raise SystemExit(f"{project} Bun JUnit mismatch: missing {missing}, extra {extra}")

if diagnostic:
    sys.exit(0)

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
    sources = [folder / "lcov.info" for folder in folders]
    coverage = Path("coverage/lcov.info")
    if not all(source.stat().st_size for source in sources) or (mixed and not coverage.stat().st_size):
        raise SystemExit("Missing backend shard coverage")
    coverage.parent.mkdir(exist_ok=True)
    # Append each project once. Earlier reports can be much larger than this one.
    with coverage.open("r+b" if mixed else "wb") as output:
        if mixed:
            output.seek(-1, os.SEEK_END)
            if output.read(1) != b"\n":
                output.write(b"\n")
        for source in sources:
            with source.open("rb") as incoming:
                shutil.copyfileobj(incoming, output)
                incoming.seek(-1, os.SEEK_END)
                if incoming.read(1) != b"\n":
                    output.write(b"\n")

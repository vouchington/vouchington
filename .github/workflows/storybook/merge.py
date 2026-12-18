import json
import os
from pathlib import Path
from xml.etree import ElementTree

report = os.environ["VITEST_JUNIT_OUTPUT_FILE"]
merged = ElementTree.Element("testsuites")
coverage = Path("coverage/lcov.info")
coverage.parent.mkdir(exist_ok=True)
missing = []
with coverage.open("wb") as output:
    for shard in json.loads(os.environ["SHARDS"]):
        directory = Path(f"results/storybook-results-{shard}")
        junit = directory / report
        if junit.is_file():
            merged.extend(ElementTree.parse(junit).getroot())
        else:
            missing.append(junit)
        if os.environ["COVERAGE"] == "true":
            source = directory / coverage
            if source.is_file() and source.stat().st_size:
                output.write(source.read_bytes().rstrip() + b"\n")
            else:
                missing.append(source)

for key in ("tests", "failures", "errors", "skipped"):
    merged.set(key, str(sum(int(suite.get(key, "0")) for suite in merged)))
merged.set("time", str(sum(float(suite.get("time", "0")) for suite in merged)))
ElementTree.ElementTree(merged).write(report, encoding="utf-8", xml_declaration=True)
if missing:
    raise SystemExit(f"Missing shard results {missing}")

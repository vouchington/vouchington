import base64
import gzip
import json
import math
import sys

# An empty planner output runs all ~550 files. The workflow skips [].
selection = sys.argv[1]
count = 2
if selection:
    files = [] if selection == "[]" else json.loads(gzip.decompress(base64.b64decode(selection)))
    count = max(1, math.ceil(len(files) / 280))
shards = list(range(1, count + 1))
print("shards=" + json.dumps(shards))
print("artifacts=" + " ".join(f"storybook-results-{shard}" for shard in shards))

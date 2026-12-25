import base64
import gzip
import json
import math
import sys
from pathlib import Path

# On a slow runner, 290 files used the whole 180-second session budget.
FILES_PER_SHARD = 200

# An empty planner output runs every story file. The workflow skips [].
selection = sys.argv[1]
if selection == "":
    files = list(Path("web/storybook").rglob("*.stories.ts*"))
    if not files:
        sys.exit("No story files found under web/storybook")
elif selection == "[]":
    files = []
else:
    files = json.loads(gzip.decompress(base64.b64decode(selection)))
count = max(1, math.ceil(len(files) / FILES_PER_SHARD))
shards = list(range(1, count + 1))
print("shards=" + json.dumps(shards))

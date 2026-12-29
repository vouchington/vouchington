"""Temporary Linux process-tree measurement for #10660."""
import os
import sys
import time
from pathlib import Path

root = int(sys.argv[1])
start = time.monotonic()
peak = 0
cpu = 0
last = -15
while True:
    processes = {}
    for path in Path('/proc').glob('[0-9]*/stat'):
        try:
            fields = path.read_text().rsplit(')', 1)[1].split()
            processes[int(path.parent.name)] = (int(fields[1]), sum(map(int, fields[11:15])), int(fields[21]))
        except OSError:
            pass
    if root not in processes:
        break
    tree = {root}
    while children := {pid for pid, (parent, _, _) in processes.items() if parent in tree} - tree:
        tree |= children
    peak = max(peak, sum(processes[p][2] for p in tree) * os.sysconf('SC_PAGE_SIZE') / 1048576)
    cpu = max(cpu, sum(processes[p][1] for p in tree) / os.sysconf('SC_CLK_TCK'))
    elapsed = time.monotonic() - start
    batches = len(list(Path('store-results').glob('*/junit.xml')))
    if elapsed - last >= 15 or Path('.shard-ended').exists():
        print(f'[measure] wall={elapsed:.2f}s cpu={cpu:.2f}s peak={peak:.1f}MiB batches={batches}', flush=True)
        last = elapsed
        if Path('.shard-ended').exists():
            break
    time.sleep(0.5)

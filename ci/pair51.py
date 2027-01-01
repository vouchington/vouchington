"""Temporary paired Linux benchmark for #10660."""
from pathlib import Path
import os,resource,subprocess,time
import hashlib
files=os.environ['CI_SHARD_FILES']
if not files or os.environ.get('GITHUB_EVENT_NAME')!='workflow_dispatch':
    raise SystemExit('Expected manual fixed assignment')
print('[assignment]',hashlib.sha256(files.encode()).hexdigest(),flush=True)
start=time.monotonic()
child=subprocess.Popen(['bash','-eo','pipefail','.github/workflows/tests-backend-unit-run-backend-tests.sh'])
peak=0
while child.poll() is None:
    processes={}
    for path in Path('/proc').glob('[0-9]*/stat'):
        try:
            fields=path.read_text().rsplit(')',1)[1].split()
            processes[int(path.parent.name)]=(int(fields[1]),int(fields[21]))
        except OSError:
            pass
    tree={child.pid}
    while more:={pid for pid,(parent,_) in processes.items() if parent in tree}-tree:
        tree |= more
    peak=max(peak,sum(processes[p][1] for p in tree if p in processes))
    time.sleep(.25)
usage=resource.getrusage(resource.RUSAGE_CHILDREN)
print(f'[pair51] wall={time.monotonic()-start:.2f} cpu={usage.ru_utime+usage.ru_stime:.2f} peak={peak*os.sysconf("SC_PAGE_SIZE")/1048576:.1f}')
raise SystemExit(child.returncode)

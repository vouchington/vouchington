# Find your friends

The `find-your-friends` domain on `background` routes each dispatch and sync by job name. The three daily
dispatchers share one slot in `dispatch_friends`. Each retains its own account cursor.
Facebook and GitHub each have five sync slots and five starts per second. X has two slots
and one start every two seconds. These windows apply independently to each provider.

Single and bulk requests throttle the same account for five minutes. A continuation adds
a hash of the resume position to that account key so the active page cannot suppress it.
The worker resolves the account UUID again before every page and skips deleted accounts.

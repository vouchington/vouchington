# Trust System reference

[Back to Trust System](trust-system.md)

## Contribution Gating

Trust starts before the first contribution. New accounts face gating to raise the cost of abuse.

### Gating Tiers

| Tier                 | Rule                                                                                         | Rationale                                                                 |
| -------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **Time-based**       | Free accounts wait before submitting experiences or reviews                                  | Forces bots to maintain accounts for a while before they can act          |
| **Payment-based**    | Paid Plus accounts bypass the wait and get immediate contribution access                     | Real humans willing to pay are unlikely to be bots; also a revenue signal |
| **Reputation-based** | The first contributions from new accounts are held for review before appearing in aggregates | Catches spam and low-quality data early, before it pollutes aggregates    |

### Interaction Between Gating and Trust

- During the gating period, contributions are recorded but not included in aggregates.
- After the gating period, contributions are retroactively included with appropriate trust weight.
- Gating parameters are runtime configuration, tuned against abuse patterns.
- Contribution quotas use rolling windows and are best effort: each admission counts committed consumption, so concurrent requests by one user may briefly exceed a window.
- Votes and user-subject relation creates share a separate trailing 24-hour allowance that depends on the membership plan; the values are `limits` in `backend/services/contribution-gating/vote-relation-admission.mts`. Administrators bypass it. Following a user checks capacity for the incidental vouch without consuming a slot.
- Posts (discussions, reviews, experiences, topic recommendations) are limited both by a shared post limit and by their own type limit. Comments have only their own limit: they neither count against nor are blocked by the shared post limit, so posting never stops a member from commenting.

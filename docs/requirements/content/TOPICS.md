# Topics

Managing topics can only be done by an administrator. Topic types, creation rules, aliases and
lifecycle are read from `backend/services/topics` and the topic schema.

## Current content and revision history

The topic owns its current content and the attribution for its latest administrator-authored content
change. Revision history can expire without changing that content, who changed it, or when.
Deleting the attributed account clears its identity rather than attributing the content to an older
revision's author. The public attribution remains nullable.

Revision history is finite, including a topic's newest revision. History and rollback surfaces can
only use retained revisions and must allow a topic with none. Current topic reads do not depend on
revision history.

## Type vs facet

The taxonomy has two explicit axes:

- **Primary kind, `topic_type`.** Mutually exclusive. It drives routing and the 1:1
  structured-attribute extension table. A new type must justify itself with type-specific
  routing, SEO, or UI, or with a type-specific 1:1 extension table with its own validation. A
  minimal reference entity is a default `topic` with `noindex` and reviews disabled, not a distinct
  type.
- **Additive facets, extension tables.** Spending category and retailer are roles any topic can
  carry regardless of type. They are not mutually exclusive with each other or with the primary kind.

An experience template is an additive facet. Authorized topic administrators can assign a built-in
template when creating or editing a topic. The facet does not change its routing or primary kind.
The first tagged topic selects the template. Other topics are tags and can use any primary kind
or template. Topics without a facet accept free-form experiences.

The frontend topic picker's type filter is a UX affordance, not a validation contract. Backend
validation is the enforcement.

## Alias unlink

An accepted unlink detaches the alias from its topic immediately, so readers and new categorisation
treat it as unlinked before the relation rows are gone. The row stays until bounded jobs finish
deleting those relations and recording each page's publication change. A hashtag alias remains
after that work so it can be claimed again. Clients receive acceptance, then see the finished
alias state on a later read.

## Follower preview

The topic follower preview inspects a bounded number of the viewer's follows per request. A response
with no `users` and a `next_cursor` is unfinished, not empty, and a continuation's `total` counts
only what follows its cursor.

## Merge lifecycle

A merge consolidates current references into one topic so follows, content, feeds and program
links continue to describe the same destination. The source remains as a redirect and as the
identity of its historical audit records. Publication capture connects the reference changes to
the asynchronous refresh of published content.

Ordinary mutations of reserved participants are refused until the operation finishes. A rejected
preflight releases the reservation without applying merge effects. Once consolidation begins,
an interrupted merge retains its reservation and resumes rather than exposing a partial success.
The source becomes a redirect after domain consolidation. The operation remains running and keeps
its reservation until publication and cache effects are admitted and temporary state is released.
The requester can be deleted while work continues; retained attribution does not authorize later
requests.

Merging across primary kinds would discard a different structured identity, so both topics must
have the same primary kind. The destination owns the surviving extension data. When a unique
subtype relationship has no defined consolidation policy, the merge refuses the conflict instead
of silently losing either relationship. Conflicting live feed ownership follows the same rule.

Live relations survive collisions with removed relations; among live claims, verification takes
precedence. Merging directly related topics removes the resulting self-relation, while a merge
that would create an indirect parent cycle is refused.
The merge refuses ancestry deeper than a configured depth. Image placements retain their source
identity as history.

Classifier candidates are administrative configuration owned by their topic. A merge discards the
source candidates and their dependent configuration; the destination keeps only its own candidates.
Classifier results remain derived; obsolete topic results are skipped
without retargeting the provider's answer to the destination.

Local detector outcomes are immutable run receipts needed for completion and replay, so a merge
retains them. An inactive label topic cannot produce a current relation or vote.

# Moderation Flows

The platform moderates in layers. Non-admin user-created posts go through an automated clearance
pipeline (spam and policy screening, then LLM agents) before becoming visible. Admin-created
non-story posts are trusted on create, but community approval requirements can still hold a
community-published post for manual approval, and a later edit resets an admin post into the
normal pipeline. User reports are the manual escalation path. Community owners and moderators have
community-scoped tools, and site admins have global control.

## Editing a decided post

A post's link is not part of its content. An edit that changes only the link, or that sends the
title and text back unchanged, keeps the post's clearance decision and asks for no new check. The
link is still checked when it is saved: it must be an allowed, unblocked https destination, and a
community that blocks links refuses it. The automated checks never read the link.

An edit that changes the content is decided again. A post that staff rejected or held goes to the
staff review queue instead: the checks run and record their results, but only staff, or an accepted
appeal, publish it. Returning to content staff rejected or held waits for staff too. Returning to
content the checks already decided applies their stored results.

## Reports

**Flow:** a report creates or updates one pending row; see [Reporting](./REPORTING.md).

Queue claims and disturbing-media reveals are short-lived operating state. The daily retention
sweep removes stale entries after their claim and exposure windows, while a renewed claim or recent
reveal stays available. Moderation cases, reports, and appeals keep their separate durable lifecycle;
copyright evidence follows [its own retention policy](./COPYRIGHT-NOTICES.md#evidence-retention).

Retention leaves the decision for a post's current content intact, including when an edit restores
an earlier digest. An older version expires only after another version of the same post has aged past the
retention window. Current automated pass decisions remain available for clearance checks, while
their private evidence is cleared after that window. Review, rejection, and staff decisions keep
their evidence for their own decision lifecycle.

## Posts a community has not published

An author can open, edit and delete their own community post while it waits for approval or is
held by automod, so they can fix what got it held. They can read its images and tag it too,
hashtags included, and its page links to its tags page in place of the comments. The author sees
which of the two applies, never the rule or its text. An edit is checked by the community's rules again: an approval rule may then
publish a waiting post, while a held post stays in the queue until a moderator decides.

Nobody else gains access, the post stays out of every list, search, profile, feed and sitemap, and
voting (on the post and on its tags), saving, subscribing, commenting and following its experience
series stay unavailable until it is published. Only site moderation staff can lock it.

If a community moderator rejects a waiting post, its author can read that post read-only to see the
rejection state and the moderator's plain-text reason (when one was recorded, including reasons
already stored), with no notification. Post writes (`PATCH`, `DELETE`, voting, commenting,
bookmarking, locking), image reads, lists and public caches stay closed (and web hides the tags page
and related-tag asides). Removals, platform overrides, platform rejections, and `sexual_minors`
decisions stay closed to the author.

## Posts a community removed

An active owner or moderator of a community can read the full page of a post that was rejected or
removed from that community, so they can judge the removal and reinstate it with the post in front
of them. It is a read only: the page says why, and offers no vote, comment, edit, tag, save,
subscription or share. Moderation history links the post for the same readers. The post stays out of
every list, search, profile, feed, sitemap and public cache, and its comments stay closed.

It stays closed when the post is deleted, when platform staff rejected or held it (clearance
included) or acted on the community's review of it, and after a `sexual_minors` decision. Former
and banned moderators, moderators of other communities, members, anonymous visitors and the post's
author get no access. An anonymous post does not name its author to the moderator.

## Modmail names

A modmail thread names its member and its assigned moderator. An account without a username still
links to its profile by ID. Only `subject_deleted` and `assigned_moderator_deleted` mean that the
account was deleted, and a deleted account gets no link.

## Record lifecycle

Operational moderation history is retained only while it can support an open decision, an appeal,
or a staff audit. A daily queue seed walks each record family in bounded, resumable jobs;
unfinished families continue immediately without restarting families that have finished.
Terminal records become eligible according to their own lifecycle. Pending decisions, active
suspensions, bans, and penalties remain available until their lifecycle ends. Warnings follow their
own retention window.

Source deletion does not erase public dispute annotations, retained false-positive training labels
that still suppress a flagged post, or already released aggregate transparency counts. The released
projection is immutable even after its contributing operational rows are removed; see
[Moderation Analytics](./MODERATION-ANALYTICS.md). Member appeal history remains visible during
the appeal record's access period, while staff can follow the surviving case history independently.

## Active integrity penalty review

Staff reviews active integrity penalties on a recurring due queue and either confirms continued
enforcement or revokes the penalty. A review records who made the decision and schedules the next
review; it never silently lifts or renews the sanction on the member's behalf.
Each confirmation also leaves a durable staff action with its prior and next deadline, so later
reviews cannot replace the evidence of an earlier decision. Retained user identities preserve
reviewer and subject attribution after account deletion without granting access to the deleted
account; an open preservation hold on the subject defers removal of review history.

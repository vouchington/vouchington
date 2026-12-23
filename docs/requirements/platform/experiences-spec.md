# Experiences Specification

## Template selection and storage

The primary topic offers a built-in template for credit cards, bank accounts, airline and loyalty
programs, universities, employers, citizenship and visas, or property management. Authors can
choose a free-form experience on any topic and tag more topics on the same report. Free-form
experiences have a short neutral outcome and a story. They remain visible in the topic's experience
list and do not supply template summary or timeline facts.

Each template defines its attempts, outcomes, and optional fields. A day is the default
precision. Authors can select a month if they do not remember the day. A month is stored as the
first day with month precision. Topic summaries exclude pending outcomes. The five new verticals
start with their initial fields. Revisit optional fields after authors have posted real reports.

If two topics have different experience templates, the admin chooses which template the merged
topic offers, including no template when one topic has none. A merge between topics with the same
template proceeds as usual. Existing structured reports keep the template they were written with.

The `experiences` table owns one report per post. It stores the template, attempt, outcome,
reported date and precision, and subject in columns. An outcome can be free-form text.
Score brackets, credit limits, and bank offer requirements have typed fields in subtype tables.
The `details` JSONB column holds only display data, validated with the selected template's JSON
Schema. Search and insights read typed columns. The post projection builds the public response
from the report and its tags.

Experiences are structured, typed records that users submit alongside posts. Unlike free-text
reviews they follow a schema per vertical, which enables aggregation, comparison, and trend
analysis. Schemas and validation live in `ts-shared/experiences` and
`backend/services/experiences`.

## Decisions

- **Public by design.** Experiences are public so they can be aggregated. Financial fields are
  pre-filled from a member's private financial profile but become part of the public post once
  submitted.
- **Anonymous posting.** A member can post anonymously to contribute to aggregates while decoupling
  the data from their public identity. Other users see only "anonymous"; the creator and
  administrators retain the author metadata. An anonymous post never reaches a feed, or
  ranks higher in one, because the viewer follows its author: that would name the author.
- **Profile pre-fill is opt-in on the way back.** Profile-sourced fields are pre-filled and
  overridable per submission. Writing changes back to the profile requires an unchecked-by-default
  choice and is best effort. A failed profile save leaves the post published.
- **A member's profile needs their permission.** A household owner can report a member's
  experience, but the profile is not pre-filled or written until the member allows
  [financial access](../users/USER_SETTINGS.md#member-financial-access).
- **Approved cards are a separate opt-in.** After an approved card application, the composer offers
  an unchecked option to add the primary card or rewards-program status to the subject's profile.
  The record is saved after publishing. The post stays published if that save fails.
- **Household subjects are private.** Experiences default to the author. A household owner can
  choose a member, whose profile supplies the pre-fill and receives any opted-in update. Only the
  author and administrators can see the subject. Removing the authorizing membership clears the
  subject link and ends profile updates through that experience. Publishing fixes the subject.
  The link stays cleared even if the author owns another household the subject belongs to.
  A follow-up inherits the anchor report's subject. The series keeps its public links after
  membership removal and the reports are the sole source of subject data.
  The post and its author remain,
  and any referral attribution belongs to the author.
- **Per-application facts stay per-application.** For example, an existing relationship with an
  issuer reflects the applicant's state at that application and is deliberately not profile-scoped.
- **Extensible and versioned.** New verticals add schemas without changing the core data model, and
  an in-document schema version allows evolution without migrations.
- **Insights sample the latest public points.** Topic insights aggregate the latest public data
  points inside a configured year window, capped per topic. REST and MCP read that same sample.
  Empty topics stay at zero.

## Experience series

Authors can add a follow-up from an earlier experience. The first follow-up starts a series.
Later follow-ups join the same series and can use different topics and templates. The author,
subject, and anonymity must match throughout the series. Post IDs provide the order.

Search, feed, and community cards show up to five recent members. An experience page shows up to five earlier
and five later members. Each read applies the viewer's access rules to each member. Deleting
an experience removes it from the series. The daily database retention job removes empty
series in bounded pages and resumes its scan across runs.

Saving an experience bookmarks that post. Members can follow a series to see its follow-ups
in their personalized feed, and independently subscribe for notifications about new follow-ups.
Both actions apply to the series and survive deletion of an individual experience. Feed and
notification delivery check access, and notifications deduplicate recipients across subscriptions.

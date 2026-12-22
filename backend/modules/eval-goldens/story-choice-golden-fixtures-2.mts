import {
  storyChoiceGolden,
  type StoryChoiceGoldenFixture,
} from './story-choice-golden-fixtures.mts'

export const storyChoiceGoldenFixtures2: readonly StoryChoiceGoldenFixture[] = [
  storyChoiceGolden('synthetic-story-review-against-launch', {
    incoming: [
      'Bench Test Weekly',
      '2030-09-20',
      'Teravine Slate 5 review: a fine screen, a weak speaker',
      'After two weeks with the tablet, we found the display excellent and the sound thin.',
    ],
    candidates: [
      [
        'Teravine Newsroom',
        '2030-09-01',
        'Teravine announces the Slate 5 tablet',
        'Teravine today announced the Slate 5, which ships next month.',
      ],
    ],
    match: null,
    rationale: 'A product review is not the same story as the product launch.',
  }),
  storyChoiceGolden('synthetic-story-similar-incidents-holdout', {
    incoming: [
      'Security Notebook',
      '2030-10-06',
      'Attackers slip malicious code into the fernparse library',
      'A tampered release of the open-source fernparse package stole environment secrets.',
    ],
    candidates: [
      [
        'Security Notebook',
        '2030-10-05',
        'Data leak exposes users of the Pellet deploy tool',
        'A misconfigured Pellet server exposed customer email addresses.',
      ],
      [
        'Patch Daily',
        '2030-10-04',
        'Malicious release found in the tidelog library',
        'Maintainers of tidelog pulled a poisoned version of their logging package.',
      ],
    ],
    match: null,
    rationale: 'Similar security incidents affecting different projects are separate stories.',
  }),
  storyChoiceGolden('synthetic-story-right-incident-among-similar', {
    incoming: [
      'Patch Daily',
      '2030-10-07',
      'tidelog maintainers detail how the poisoned release got out',
      'A stolen publishing token let the attacker upload the bad tidelog version last week.',
    ],
    candidates: [
      [
        'Security Notebook',
        '2030-10-06',
        'Attackers slip malicious code into the fernparse library',
        'A tampered fernparse release stole environment secrets.',
      ],
      [
        'Patch Daily',
        '2030-10-04',
        'Malicious release found in the tidelog library',
        'Maintainers of tidelog pulled a poisoned version of their logging package.',
      ],
    ],
    match: 1,
    rationale: 'The follow-up explains the tidelog incident and not the fernparse one.',
  }),
  storyChoiceGolden('synthetic-story-same-company-other-event', {
    incoming: [
      'Market Slate',
      '2030-11-10',
      'Osprey Lantern Airways cuts 300 office jobs',
      'The airline said the reductions affect head-office staff.',
    ],
    candidates: [
      [
        'Market Slate',
        '2030-11-08',
        'Osprey Lantern Airways reports a record quarter',
        'Revenue rose as summer bookings grew.',
      ],
      [
        'Runway Notes',
        '2030-11-09',
        'Osprey Lantern Airways adds three winter routes',
        'The new flights start in December.',
      ],
    ],
    match: null,
    rationale: 'Earnings and new routes are different events from the job cuts.',
  }),
  storyChoiceGolden('synthetic-story-direct-cross-company-reference-holdout', {
    incoming: [
      'Brackenfold Newsroom',
      '2030-12-02',
      'Brackenfold confirms it will join Teravine to build the shared charging dock',
      'The standard Teravine unveiled with Brackenfold this morning will appear in Mule robots next year.',
    ],
    candidates: [
      [
        'Teravine Newsroom',
        '2030-12-02',
        'Teravine and Brackenfold unveil a shared charging dock standard',
        'The two companies announced one dock that charges both tablets and home robots.',
      ],
      [
        'Teravine Newsroom',
        '2030-11-28',
        'Teravine opens a new repair centre',
        'The centre will handle tablet repairs.',
      ],
    ],
    match: 0,
    rationale: 'A second company directly references the same joint announcement.',
  }),
  storyChoiceGolden('synthetic-story-same-topic-different-event', {
    incoming: [
      'Harbor Ledger',
      '2030-12-15',
      'Port Sable ferry crews vote to strike',
      'Deckhands at Port Sable will walk out next week over rosters.',
    ],
    candidates: [
      [
        'Coast Bulletin',
        '2030-12-14',
        'Gull Island ferry resumes after dock repairs',
        'Passenger sailings restarted on Saturday.',
      ],
      [
        'Coast Bulletin',
        '2030-12-13',
        'Northpoint ferry orders an electric vessel',
        'The boat is due in two years.',
      ],
    ],
    match: null,
    rationale: 'The articles share the ferry topic but none covers the Port Sable strike vote.',
  }),
]

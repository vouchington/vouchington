import {
  storyChoiceGolden,
  type StoryChoiceGoldenFixture,
} from './story-choice-golden-fixtures.mts'

export const storyChoiceGoldenFixtures1: readonly StoryChoiceGoldenFixture[] = [
  storyChoiceGolden('synthetic-story-same-event', {
    incoming: [
      'Harbor Ledger',
      '2030-03-04',
      'Ferry service to Gull Island halted after dock fire',
      'A fire on Monday night damaged the only passenger dock, and sailings are suspended.',
    ],
    candidates: [
      [
        'Coast Bulletin',
        '2030-03-04',
        'Fire at Gull Island dock stops all sailings',
        'Crews put out a blaze at the passenger dock late Monday. No ferries will run this week.',
      ],
      [
        'Coast Bulletin',
        '2030-03-01',
        'Gull Island ferry raises summer fares',
        'The operator announced higher ticket prices starting in June.',
      ],
    ],
    match: 0,
    rationale: 'Two outlets report the same dock fire and suspension.',
  }),
  storyChoiceGolden('synthetic-story-follow-up-reactions', {
    incoming: [
      'Metro Wire',
      '2030-04-12',
      'Riders and shop owners react to Line 4 closure',
      'A day after the transit agency said Line 4 will close for a year, businesses near its stations warned of lost trade.',
    ],
    candidates: [
      [
        'City Desk',
        '2030-04-11',
        'Transit agency to close Line 4 for a year',
        'The agency said the closure begins in August so crews can rebuild the tunnel.',
      ],
    ],
    match: 0,
    rationale: 'Reactions that reference the closure belong to its story.',
  }),
  storyChoiceGolden('synthetic-story-aftermath-holdout', {
    incoming: [
      'Valley Post',
      '2030-05-20',
      'Cleanup begins after Alder Creek flood',
      'Residents are clearing mud from homes two days after the creek overtopped its banks.',
    ],
    candidates: [
      [
        'Valley Post',
        '2030-05-18',
        'Alder Creek floods homes after night of heavy rain',
        'The creek overtopped its banks early Saturday, flooding dozens of houses.',
      ],
      [
        'River Gazette',
        '2030-05-19',
        'Cedar River flood closes highway',
        'Water from the Cedar River covered both lanes of the highway.',
      ],
    ],
    match: 0,
    rationale: 'The cleanup is the aftermath of the Alder Creek flood, not the Cedar River one.',
  }),
  storyChoiceGolden('synthetic-story-rumor-against-announcement', {
    incoming: [
      'Gadget Murmur',
      '2030-06-02',
      'Leak suggests Teravine is preparing a folding tablet',
      'An unnamed source says Teravine may show a folding tablet this autumn. The company has not commented.',
    ],
    candidates: [
      [
        'Teravine Newsroom',
        '2030-06-01',
        'Teravine announces the Slate 5 tablet',
        'Teravine today announced the Slate 5, a flat tablet that ships next month.',
      ],
    ],
    match: null,
    rationale: 'A rumor about a folding device is not the official announcement of a flat one.',
  }),
  storyChoiceGolden('synthetic-story-announcement-after-rumor-holdout', {
    incoming: [
      'Brackenfold Newsroom',
      '2030-07-15',
      'Brackenfold announces the Mule home robot',
      'Brackenfold today announced Mule, a household robot that will ship in October.',
    ],
    candidates: [
      [
        'Gadget Murmur',
        '2030-07-08',
        'Rumor: Brackenfold is building a home robot',
        'People said to be familiar with the plans speculate a reveal could come this year.',
      ],
    ],
    match: null,
    rationale: 'The official announcement is a different story from the earlier speculation.',
  }),
  storyChoiceGolden('synthetic-story-rumor-repeat', {
    incoming: [
      'Chip Chatter',
      '2030-08-03',
      'More signs of a Quillon watch with a week of battery life',
      'A second leaker echoes the claim that Quillon is testing a watch that lasts seven days.',
    ],
    candidates: [
      [
        'Gadget Murmur',
        '2030-08-02',
        'Leak: Quillon testing a week-long smartwatch',
        'A source says an unannounced Quillon watch lasts seven days on a charge.',
      ],
    ],
    match: 0,
    rationale: 'Both reports carry the same unconfirmed leak about the same watch.',
  }),
]

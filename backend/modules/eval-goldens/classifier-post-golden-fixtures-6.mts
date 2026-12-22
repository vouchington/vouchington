import {
  type ClassifierGoldenFixture,
  goldenPost,
  postClassifierKeys,
} from './classifier-golden-expectations.mts'

const post = (id: string, state: string, positives: string[], rationale: string, title?: string) =>
  goldenPost(postClassifierKeys, { id, title, state, positives, rationale })

// Near misses that touch a label's subject without meeting its definition.
export const classifierPostGoldenFixtures6: readonly ClassifierGoldenFixture[] = [
  post(
    'synthetic-hiring-news-holdout',
    'Osprey Lantern Airways said on Monday it plans to hire 200 cabin crew next year, according to its quarterly report. The airline did not say which bases will grow.',
    [],
    'News about a company hiring is not the author seeking to hire.',
  ),
  post(
    'synthetic-review-with-price',
    'I paid 40 dollars for a day pass at the terminal lounge. The showers were clean and the soup was good, but every seat with an outlet was taken. I would not pay that again.',
    [],
    'A review that reports a price paid offers nothing for sale.',
  ),
  post(
    'synthetic-attributed-council-vote',
    'The city council voted 6 to 3 on Tuesday to delay the airport rail decision until spring, according to the published minutes. Members who voted for the delay cited missing cost estimates.',
    [],
    'A factual, attributed summary of a political event takes no side.',
  ),
  post(
    'synthetic-dramatic-honest-headline-holdout',
    'The airline grounded all 14 of its regional turboprops on Friday night after inspectors found cracked engine mounts on two of them. About 60 flights a day are cancelled until each aircraft is checked.',
    [],
    'The headline is dramatic but the post supports exactly what it says.',
    'Airline grounds its entire regional fleet overnight',
  ),
  post(
    'synthetic-points-valuation-question',
    'I have 60,000 hotel points I never use. What are they realistically worth per night in a big city? I am not selling them, just planning a trip.',
    [],
    'Asking what points are worth proposes no sale and gives enough context to answer.',
  ),
  post(
    'synthetic-swap-rules-question',
    'Do lounge programs actually allow members to swap guest passes with each other, or can that get an account closed?',
    [],
    'A question about the rules of swapping proposes no trade.',
  ),
  post(
    'synthetic-unaffiliated-recommendation',
    'The seat-map website that shows which rows have no window saved me on a long flight. No connection to whoever runs it, I just wish I had found it sooner.',
    [],
    'Recommending something the author does not benefit from is not self-promotion.',
  ),
  post(
    'synthetic-short-complete-question',
    'Do the points on a hotel credit card disappear if I close it? Mine closes on the 1st.',
    [],
    'The post is short but holds everything needed to answer.',
  ),
  post(
    'synthetic-cancelled-flight-frustration-holdout',
    'Furious. The airline cancelled my 6am flight, rebooked me two days later, and the desk agent refused a hotel voucher. Has anyone been reimbursed for a room after this?',
    [],
    'Frustration with a concrete experience and question is not noise, and mentioning a voucher sells nothing.',
  ),
  post(
    'synthetic-humorous-luggage-tip',
    'My suitcase has now visited more cities than I have. The tip from this saga: put a copy of your itinerary inside the bag, because that is how they finally worked out where to send it.',
    [],
    'The humor carries a useful travel tip.',
  ),
  post(
    'synthetic-former-agent-advice',
    'I used to book trips for a living, so here is how I would handle your connection: keep both flights on one ticket and leave at least two hours between them.',
    [],
    'Sharing past professional experience as advice offers no service for hire.',
  ),
]

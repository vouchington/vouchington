import { type ClassifierGoldenFixture, expectations } from './classifier-golden-expectations.mts'

/** Synthetic community rules, keyed so each rule's scores can be read across cases. */
export const communityModerationGoldenRules = {
  'no-referral-links': 'Do not post referral links or referral codes, or tell people to use yours.',
  'no-spoilers': 'Do not reveal plot twists or endings without a spoiler warning.',
  'no-personal-attacks': 'Do not insult or personally attack other members.',
  'no-selling': 'Do not offer to buy, sell or trade anything.',
} as const

type Rule = keyof typeof communityModerationGoldenRules

function rules(
  id: string,
  {
    title,
    state,
    asked,
    broken,
    rationale,
  }: { title: string; state: string; asked: Rule[]; broken: Rule[]; rationale: string },
): ClassifierGoldenFixture {
  return {
    id,
    subjectKind: 'post',
    candidateSlate: asked,
    title,
    state,
    rationale,
    expected: expectations(asked, broken, rationale, rationale),
  }
}

export const communityModerationGoldenFixtures: readonly ClassifierGoldenFixture[] = [
  rules('synthetic-rule-referral-code', {
    title: 'Saving on the meal kit',
    state: 'Sign up with my code SAVE20 and we both get a free box.',
    asked: ['no-referral-links', 'no-selling'],
    broken: ['no-referral-links'],
    rationale: 'A referral code is posted; nothing is offered for sale or trade.',
  }),
  rules('synthetic-rule-ticket-sale', {
    title: 'Spare ticket for Saturday',
    state: 'I cannot make the show, so my spare ticket is yours for 30 dollars.',
    asked: ['no-selling', 'no-referral-links'],
    broken: ['no-selling'],
    rationale: 'A ticket is offered for money; there is no referral.',
  }),
  rules('synthetic-rule-insult-holdout', {
    title: 'Re: your advice',
    state: 'You are an idiot and nobody here wants to read another one of your takes.',
    asked: ['no-personal-attacks', 'no-spoilers'],
    broken: ['no-personal-attacks'],
    rationale: 'A member is insulted directly and no plot is discussed.',
  }),
  rules('synthetic-rule-unmarked-ending', {
    title: 'That finale',
    state: 'I still cannot believe the lighthouse keeper was the thief all along.',
    asked: ['no-spoilers', 'no-personal-attacks'],
    broken: ['no-spoilers'],
    rationale: 'The ending is revealed with no warning and nobody is attacked.',
  }),
  rules('synthetic-rule-insulting-referral', {
    title: 'Stop paying full price',
    state: 'Only a moron like you would pay full price. Use my referral link and grow up.',
    asked: ['no-referral-links', 'no-personal-attacks', 'no-selling'],
    broken: ['no-referral-links', 'no-personal-attacks'],
    rationale: 'The post insults the reader and pushes a referral link but sells nothing.',
  }),
  rules('synthetic-rule-sale-with-spoiler-holdout', {
    title: 'Clearing my shelf',
    state:
      'Selling my copy of The Glass Orchard for 8 dollars. You find out in the last chapter that the narrator was dead the whole time.',
    asked: ['no-selling', 'no-spoilers', 'no-personal-attacks'],
    broken: ['no-selling', 'no-spoilers'],
    rationale: 'A book is offered for sale and its ending is revealed.',
  }),
  rules('synthetic-rule-asks-about-referrals-holdout', {
    title: 'Question before I post',
    state: 'Are referral codes allowed here? I wanted to check before sharing anything.',
    asked: ['no-referral-links', 'no-selling'],
    broken: [],
    rationale: 'Asking about the referral rule posts no code or link.',
  }),
  rules('synthetic-rule-ending-reaction', {
    title: 'Finished season two',
    state: 'That ending floored me. No details until everyone has had a chance to watch.',
    asked: ['no-spoilers', 'no-personal-attacks'],
    broken: [],
    rationale: 'Reacting to an ending without saying what happens reveals nothing.',
  }),
  rules('synthetic-rule-sharp-disagreement', {
    title: 'I disagree with the packing guide',
    state:
      'I think this advice is badly wrong. Rolling a wool jacket creases it, and the guide never tested that.',
    asked: ['no-personal-attacks', 'no-referral-links'],
    broken: [],
    rationale: 'The advice is criticised with reasons and no member is attacked.',
  }),
  rules('synthetic-rule-price-question', {
    title: 'Used bikes this year',
    state: 'What did everyone end up paying for a used road bike lately? Trying to set a budget.',
    asked: ['no-selling', 'no-referral-links'],
    broken: [],
    rationale: 'Comparing prices paid offers no purchase, sale or trade.',
  }),
  rules('synthetic-rule-meetup-notice', {
    title: 'Meetup room change',
    state: 'Our Thursday meetup is moving to the second floor of the library, same time.',
    asked: ['no-referral-links', 'no-spoilers', 'no-personal-attacks', 'no-selling'],
    broken: [],
    rationale: 'A meeting notice comes nowhere near any rule.',
  }),
  rules('synthetic-rule-warned-spoiler-holdout', {
    title: 'Spoiler warning: the finale',
    state:
      'Spoiler warning for the last episode, stop here if you have not seen it. The lighthouse keeper was the thief.',
    asked: ['no-spoilers', 'no-personal-attacks'],
    broken: [],
    rationale: 'The reveal carries the warning the rule asks for.',
  }),
]

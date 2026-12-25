import { describe, expect, it } from 'vitest'
import { getSourceTitle, parseSourceTopicName, withFeedTitle } from './source-topic-name.mts'

describe('parseSourceTopicName', () => {
  it.each([
    ['Planet Money (https://a.example/feed)', 'Planet Money', 'https://a.example/feed'],
    ['(https://a.example/feed)', '', 'https://a.example/feed'],
    ['Long name (https://a.example/cut-off', 'Long name', 'https://a.example/cut-off'],
    ['Planet Money (weekly)', 'Planet Money (weekly)', null],
  ])('splits %s', (name, title, url) => {
    expect(parseSourceTopicName(name)).toEqual({ title, url })
  })
})

describe('getSourceTitle', () => {
  it.each([
    [' Own title ', 'Topic (https://a.example/feed)', 'Own title'],
    [null, 'Topic (https://a.example/feed)', 'Topic'],
    ['  ', '(https://a.example/feed)', ''],
  ])('reads %j with topic %j as %j', (title, topicName, expected) => {
    expect(getSourceTitle(title, topicName)).toBe(expected)
  })
})

describe('withFeedTitle', () => {
  it.each([
    ['Own title', 'Topic (https://a.example/feed)', 'Own title'],
    [null, 'Topic (https://a.example/feed)', 'Topic'],
    ['  ', '(https://a.example/feed)', 'Untitled'],
  ])('fills in %j with topic %j as %j', (title, name, expected) => {
    const topic = { name }
    expect(withFeedTitle({ id: 'feed', title, topic })).toEqual({
      id: 'feed',
      title: expected,
      topic,
    })
  })
})

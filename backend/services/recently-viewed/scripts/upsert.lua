-- Upsert an entity into one or two recently-viewed sorted sets.
-- KEYS[1..n] = sorted set keys
-- ARGV[1] = ttl seconds
-- ARGV[2] = max retained entries
-- ARGV[3..n] = entity ids in observation order
if #KEYS == 0 then
  return 0
end

local ttl = tonumber(ARGV[1])
local maxLimit = tonumber(ARGV[2])
if ttl == nil or maxLimit == nil or ARGV[3] == nil then
  error('recently-viewed-upsert: ttl, max limit, and entity id are required')
end

local currentTime = redis.call('TIME')
local score = tonumber(currentTime[1]) * 1000 + tonumber(currentTime[2]) / 1000

-- Lua scripts execute atomically, so advancing past the highest stored score makes recency
-- deterministic even when consecutive or concurrent views observe the same server timestamp.
for _, key in ipairs(KEYS) do
  local latest = redis.call('ZREVRANGE', key, 0, 0, 'WITHSCORES')
  if latest[2] ~= nil then
    local latestScore = tonumber(latest[2])
    if latestScore >= score then
      score = latestScore + 0.001
    end
  end
end

for _, key in ipairs(KEYS) do
  for i = 3, #ARGV do
    redis.call('ZADD', key, score + (i - 3) * 0.001, ARGV[i])
  end
  redis.call('ZREMRANGEBYRANK', key, 0, -(maxLimit + 1))
  redis.call('EXPIRE', key, ttl)
end

return score

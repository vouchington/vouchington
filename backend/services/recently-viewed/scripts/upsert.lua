-- Upsert an entity into one or two recently-viewed sorted sets.
-- KEYS[1..n] = sorted set keys
-- ARGV[1] = ttl seconds
-- ARGV[2] = max retained entries
-- ARGV[3] = API request start in epoch ms for anonymous writes, else empty
-- ARGV[4] = user key prefix for this type
-- ARGV[5..n] = entity ids in observation order
if #KEYS == 0 then
  return 0
end

local ttl = tonumber(ARGV[1])
local maxLimit = tonumber(ARGV[2])
if ttl == nil or maxLimit == nil or ARGV[5] == nil then
  error('recently-viewed-upsert: ttl, max limit, and entity id are required')
end

-- Anonymous writes carry a transfer marker as the last key. Only a request
-- already in flight at sign-in may follow it. A replay of the retired SID
-- must neither append to the account nor recreate transferable history.
if ARGV[3] ~= '' then
  local marker = table.remove(KEYS)
  local transfer = redis.call('HMGET', marker, 'owner', 'cutoff')
  if transfer[1] then
    if tonumber(ARGV[3]) >= tonumber(transfer[2]) then
      return 0
    end
    KEYS[1] = ARGV[4] .. transfer[1]
  end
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
  for i = 5, #ARGV do
    redis.call('ZADD', key, score + (i - 5) * 0.001, ARGV[i])
  end
  redis.call('ZREMRANGEBYRANK', key, 0, -(maxLimit + 1))
  redis.call('EXPIRE', key, ttl)
end

return score

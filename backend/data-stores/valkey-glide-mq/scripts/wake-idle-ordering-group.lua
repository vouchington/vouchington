-- GlideMQ 0.20.0 can exhaust its skip budget and park the eligible head.
-- Ask its scheduler to retry promotion. Never shorten a provider's rate limit.
local group = KEYS[1]
if redis.call('ZCARD', KEYS[2]) == 0 then return 0 end
if tonumber(redis.call('HGET', group, 'active') or '0') ~= 0 then return 0 end
local nextSeq = redis.call('HGET', group, 'nextSeq')
if not nextSeq then return 0 end
local head = redis.call('ZRANGE', KEYS[2], 0, 0, 'WITHSCORES')
if head[2] ~= nextSeq and redis.call('HEXISTS', group, 'skip:' .. nextSeq) == 0 then
  return 0
end
return redis.call('ZADD', KEYS[3], 'NX', 0, ARGV[1])

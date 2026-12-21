-- KEYS[1] is the transfer marker, followed by session/user pairs for each entity type. Consume each session
-- once so a retry cannot copy its views into another account.
local ttl = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
-- Even an empty session may have an anonymous batch in flight.
local owner = redis.call('HGET', KEYS[1], 'owner')
if not owner then
  redis.call('HSET', KEYS[1], 'owner', ARGV[3], 'cutoff', ARGV[4])
  redis.call('EXPIRE', KEYS[1], ttl)
elseif owner ~= ARGV[3] then
  return 0
end
-- A retry by the original owner can finish a partial transfer without
-- advancing the cutoff. Already consumed sources are absent.
for i = 2, #KEYS, 2 do
  local source, destination = KEYS[i], KEYS[i + 1]
  if redis.call('EXISTS', source) == 1 then
    redis.call('ZUNIONSTORE', destination, 2, destination, source, 'AGGREGATE', 'MAX')
    redis.call('ZREMRANGEBYRANK', destination, 0, -(limit + 1))
    redis.call('EXPIRE', destination, ttl)
    redis.call('UNLINK', source)
  end
end
return 1

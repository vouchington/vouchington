-- KEYS are session/user pairs for each entity type. Consume each session
-- once so a retry cannot copy its views into another account.
local ttl = tonumber(ARGV[1])
local limit = tonumber(ARGV[2])
for i = 1, #KEYS, 2 do
  local source, destination = KEYS[i], KEYS[i + 1]
  if redis.call('EXISTS', source) == 1 then
    redis.call('ZUNIONSTORE', destination, 2, destination, source, 'AGGREGATE', 'MAX')
    redis.call('ZREMRANGEBYRANK', destination, 0, -(limit + 1))
    redis.call('EXPIRE', destination, ttl)
    redis.call('UNLINK', source)
  end
end
return 1

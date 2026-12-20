-- Compare the edited field on the primary, including for an apparent no-op.
-- Additional pairs can include the copyright switch's managed timestamp.
if redis.call('HGET', KEYS[1], ARGV[1]) ~= ARGV[2] then return 0 end
if #ARGV > 2 then
  redis.call('HSET', KEYS[1], unpack(ARGV, 3))
  for i = 3, #ARGV, 2 do
    redis.call('PUBLISH', KEYS[1] .. ':' .. ARGV[i], ARGV[i + 1])
  end
end
return 1

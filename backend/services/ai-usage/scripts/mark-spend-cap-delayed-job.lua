-- The registry can expire or be replaced while the job data is being written.
-- KEYS[1] = registry, ARGV[1] = generation, ARGV[2] = reserved job field.
if redis.call('HGET', KEYS[1], '__generation') ~= ARGV[1] then
  return 0
end
local phase = redis.call('HGET', KEYS[1], ARGV[2])
if phase == 'marked' then
  return 1
end
if phase ~= 'registering' then
  return 0
end
redis.call('HSET', KEYS[1], ARGV[2], 'marked')
return 1

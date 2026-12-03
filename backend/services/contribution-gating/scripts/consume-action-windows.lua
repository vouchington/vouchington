-- Atomically checks and consumes 1 or 2 contribution action rate-limit windows.
-- KEYS[1..N]: sorted set keys sharing the same Redis Cluster hash tag
-- ARGV[1]: unique random member base
-- ARGV[2..]: pairs of (ttl_seconds, limit) for each key
-- Returns { limited (0/1), retry_after_ms }
--   limited = 1: nothing is added; retry_after_ms is the longest wait until a window opens.
--   limited = 0: 1 member is added to every key with its TTL refreshed.

assert((#ARGV - 1) == (#KEYS * 2), 'ARGV length mismatch: expected base + 2 args per key')

local base = ARGV[1]
local server_time = redis.call('TIME')
local now_ms = tonumber(server_time[1]) * 1000 + tonumber(server_time[2]) / 1000

local ttls = {}
local limited = 0
local max_retry_ms = 0

for i, key in ipairs(KEYS) do
  local offset = 2 + ((i - 1) * 2)
  local ttl = tonumber(ARGV[offset])
  local limit = tonumber(ARGV[offset + 1])
  local ttl_ms = ttl * 1000
  local min_score = now_ms - ttl_ms
  ttls[i] = ttl

  redis.call('ZREMRANGEBYSCORE', key, '-inf', min_score)
  local count = redis.call('ZCOUNT', key, '(' .. min_score, now_ms)
  if count >= limit then
    limited = 1
    -- The (count - limit + 1)-th oldest entry must expire before count drops below limit.
    local need = count - limit + 1
    local entry = redis.call('ZRANGE', key, need - 1, need - 1, 'WITHSCORES')
    local wait_ms = ttl_ms
    if entry[2] then
      wait_ms = math.max(1, math.ceil(tonumber(entry[2]) + ttl_ms - now_ms))
    end
    if wait_ms > max_retry_ms then
      max_retry_ms = wait_ms
    end
  end
end

if limited == 1 then
  return { 1, max_retry_ms }
end

for i, key in ipairs(KEYS) do
  redis.call('ZADD', key, now_ms, base .. '-' .. i)
  redis.call('EXPIRE', key, ttls[i])
end

return { 0, 0 }

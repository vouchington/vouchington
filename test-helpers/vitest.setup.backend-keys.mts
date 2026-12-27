// Isolated queue workers also create TOTP credentials, guest tokens and checksummed API keys.
import './vitest.setup.stored-secret-encryption-keys.mts'

process.env.API_KEY_CHECKSUM_SECRET ??= 'this is a fake test API key checksum secret'
process.env.VOUCHA_OTP_TOKEN_HASH_SECRET ??= 'this is a fake test OTP HMAC secret'

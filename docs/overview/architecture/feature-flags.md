# Feature Flags

Runtime feature toggles backed by Valkey's `DynamicConfig` system. Flags can be changed without redeployment and reach every backend instance in real time. Web server
rendering can follow later, by up to `SHARED_READ_TTL_MS`, as described under
[Reading Flags](#reading-flags).

## Reading Flags

- **Cookie overrides**: backend and web wrappers share the `@ts-shared/feature-flags` compatibility
  facade for the base64-encoded `ff` cookie. Dependency-free codec, Boolean filtering, encoded-size,
  and safe cookie-part mechanics come from `@vouchington/utils/feature-flags`; Vouchington retains the
  cookie name, runtime codecs/configuration, and known-flag authorization. Only boolean override
  values are accepted, and only known flags can override backend results. Web effective reads apply
  the same rule to the loaded global catalog: a cookie can change only flags present in that
  catalog. When the global read fails, the catalog is empty, parsed cookie overrides stay in
  effect, and every flag the cookie does not set stays off.
- **Global server read**: Server rendering calls the same endpoint with an empty Cookie and a
  scoped `global-config` request kind. The backend accepts this device bootstrap only after
  origin-secret authentication; the edge removes any public caller's copy of that kind. The empty
  Cookie ensures the response contains global values without a user's `ff` override.
- **Web process cache**: each web server process shares that global read between renders for
  [`SHARED_READ_TTL_MS`](../../../web/lib/shared-read.ts), so a flag change can take that long to
  show on a page load. Cookie overrides are applied per render on top of the shared value. A failed
  read is not kept.
- **Endpoint policy**: feature flags gate frontend visibility. Backend APIs stay mounted so clients
  can maintain stable contracts. The launch switches `moderationTransparency`,
  `moderationQueueClaims` and `reportIntegrityDetection` also gate the server, read through
  `isFeatureFlagEnabled`, which ignores the `ff` cookie: the transparency and
  claim routes answer 404, and new reports enqueue no integrity check.

## Local overrides

Browser-local overrides use the `ff` cookie. Native clients persist device-local overrides and
merge them over the latest server response after a successful fetch. Local overrides do not change
the global Valkey value. The native override surface loads only `GET /api/v1/feature-flags`, so a
Dynamic Config list, detail, history, or write failure cannot block device overrides. Only
administrators and developers see these controls. Effective flag changes update native consumers
and feature-gated navigation immediately. Each native client exposes overrides as a standalone
Engineering entry with no web href; Dynamic Config remains a separate workflow.

## Private media uploads

The backend owns `privateMediaUploads`. Keep it off until child-safety screening is
decided and the remaining phases of #11611 are ready. Transcript checks and sampled-frame
moderation do not publish an upload. Remove the gate after stable rollout.
Disabling it returns 404 for both POSTs. Owner reads, deletion and cleanup continue.

1. POST `/api/v1/media/upload-url` with `content_type` and integer `content_length`.
   Use video/mp4, video/quicktime, audio/mpeg, audio/mp4 (M4A) or audio/wav.
   PUT exactly that many bytes to `upload.upload_url` within 15 minutes with
   `upload.headers`. The signature requires a create-only PUT with a pending tag.
2. POST `/api/v1/media/:id/completions` after PUT. A repeat returns the
   current state. With the flag on, both a repeat and GET return 404 for a
   completed upload whose placement is withheld.
   GET `/api/v1/media/:id` returns the same private projection, `upload.id` and
   `upload.status` (pending, processing, complete or failed). Complete means the worker
   verified the byte count and tracks, computed SHA-256 and confirmed conversion.
   After conversion the worker stores a timestamped transcript of speech and on-screen
   text. An empty transcript is a valid result. Deployed workers read the Gemini model
   from MEDIA_TRANSCRIPT_MODEL and stage files larger than the inline limit through
   VERTEX_BATCH_BUCKET. images-work-config holds the per-person and overall
   transcription spend caps and the paid attempt limit. The spend cap counts
   every paid attempt in the last 24 hours, including failed attempts and
   attempts whose upload was later deleted. Reaching a cap or the attempt
   limit leaves the upload unpublished.
   Nothing delivers this media today. GET returns the upload id and status.
   There is no object download route, and media cannot be attached to a post.
   It conveys no playback or attachment permission.
3. DELETE `/api/v1/media/:id` hides the row immediately. Cleanup removes the object.
   Account exports include metadata in media-uploads.csv. Account erasure detaches
   rows in batches and leaves object deletion recoverable.

The images-work-config defaults for media_audio_bytes and media_video_bytes are
100 and 500 MiB with ceilings of 256 and 1024 MiB. media_daily_cap counts grants
including deletions over 24 hours (default 10, maximum 100).

Use a dedicated private, unversioned S3 bucket named by S3_BUCKET_PRIVATE_MEDIA
on the API and worker. Block public access and grant no delivery role access.
Grant the API s3:PutObject and s3:PutObjectTagging under `uploads/*`.
Match the [private media policy](https://github.com/vouchington/vouchington-infra/pull/858)
before enabling uploads.

- Workers need s3:GetObject, s3:DeleteObjectTagging and s3:DeleteObject under
  `uploads/*`, s3:DeleteObject under `derived/*` and s3:ListBucket on the bucket
  restricted to `s3:prefix` matching `derived/*`. Even unsubmitted deletions list outputs.
- Grant workers mediaconvert:CreateJob on `queues/Default`, mediaconvert:GetJob and
  mediaconvert:CancelJob on `jobs/*`, and iam:PassRole only for MEDIA_CONVERT_ROLE
  with iam:PassedToService set to `mediaconvert.amazonaws.com`.
- On the media events queue, workers need sqs:ReceiveMessage, sqs:DeleteMessage,
  sqs:ChangeMessageVisibility and sqs:GetQueueAttributes.
- MEDIA_CONVERT_ROLE needs s3:GetBucketLocation on the bucket, s3:GetObject under
  `uploads/*` and s3:PutObject and s3:AbortMultipartUpload under `derived/*`.

Allow browser PUT from the application origin
with content-type, if-none-match and x-amz-tagging. Expire only pending=true objects
after two days, including late PUTs. The worker clears that tag on validation.
The image staging bucket expires all objects and cannot retain validated uploads.

The CPU worker probes local bytes in a permission-restricted MediaInfo child with
a 15 second deadline, 64 MiB JS heap, 128 MiB WASM memory and 4 KiB output limit.
Set media_duration_seconds in images-work-config (default 600, maximum 3600).
Disabling the flag stops new submissions. Existing jobs still reconcile.

Entering processing binds the private placement. While withheld, an unclaimed
upload skips download and probing. Restoration allows a later retry before expiry. The submission claim requires its
current, completed allow decision and an active owner. A late success preserves the
placement revision, so withholding still covers the original and every output.
Deletion retires the placement and purges the upload prefix after the job stops.

The worker claims submission once per upload. MediaConvert writes AAC audio,
single-pass H.264 video at 1280 and 640 pixel long-edge limits and a poster under
`derived/<id>/` as applicable. MEDIA_CONVERT_ROLE grants the service access.
MEDIA_EVENTS_SQS_QUEUE_URL carries terminal notifications. Workers check job
state with MediaConvert before updating the row. A missed event leaves work
due for polling. When submission returns no ID, only a matching event can
recover it. Failure and deletion clear the SHA-256 digest. After a day the worker fails the upload and sweeps its prefix.
Local development and tests simulate conversion without creating playable outputs.

The background CPU queue runs content-analysis.private-media with only an ID.
The hourly upload cleanup resubmits due work, moving each admitted batch back
ten minutes. Pending grants expire after an hour. Processing can retry for a day.

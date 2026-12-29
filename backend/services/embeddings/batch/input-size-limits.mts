// The config registry reads these limits without loading the Vertex request client.
export const MAX_BATCH_RECORDS = 1_000_000
export const MAX_BATCH_INPUT_BYTES = 1_000_000_000
export const MAX_IMAGE_EMBEDDING_BYTES = 4 * 1024 * 1024

// Admission only needs room for one actual serialized row. The builder enforces the exact byte cap.
export const minimumImageBatchSizeMB = (records: number): number => (records * 512) / 1024 / 1024
export const minimumTextBatchSizeMB = (records: number): number => (records * 512) / 1024 / 1024

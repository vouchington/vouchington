# UI Components reference

[Back to UI Components](COMPONENTS.md)

## RSC boundary view models

Normalized API envelopes stay on the server when only a subset is interactive. Server projectors
construct serializable display models, precompute canonical hrefs where practical, and retain only
records and sidecars referenced by rendered result IDs. Failed requests remain `null`; successful
responses with no displayable records remain `[]`.

`PostList` retains the raw response because it fetches subsequent pages in the browser and merges
every response field. New exceptions require an inline AST-grep ignore explaining that data flow.

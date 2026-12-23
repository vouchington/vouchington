# Monetary Values

Vouchington represents first-party money as currency-aware integers. Ordinary `Money` and
`ScaledMoney` follow Stripe's wire convention: lowercase ISO 4217 currency codes and numeric
integer amounts. MRR and community AI cost totals carry their unbounded same-currency integer
smallest-unit totals as canonical digit strings so JSON cannot round them. No contract uses binary
floating-point or a decimal major-unit string for money.

## Currency Catalog

`currencies` is the authoritative catalog. Its `minor_unit_exponent` converts a major-unit amount
to its ordinary minor unit. For example, USD has exponent 2, so USD 12.34 is 1,234 minor units. JPY
has exponent 0, so JPY 1,234 is 1,234 minor units.

## Public Types

The structural contracts are the types in [`ts-shared/money`](../../../ts-shared/money/index.mts).

- `Money.amount` is an integer in the currency's minor unit.
- `ScaledMoney.amount` is an integer in millionths of the major currency unit. It is used when a
  value can be smaller than the ordinary minor unit or an aggregate can produce a fraction of one.
- `MoneyRange.minimum` is inclusive. A non-null `maximum` is exclusive, greater than `minimum`,
  and uses the same currency. A null maximum means no upper bound.
- `Money.amount` and `ScaledMoney.amount` are non-negative JSON-safe integers. Business rules may
  impose a narrower range or require a positive value.
- `ScaledMoneyAggregate.amount` is a canonical non-negative integer string. MRR and community AI
  cost totals use it because their scale-six same-currency totals may exceed the JSON-safe integer
  range.

Point valuations use `ScaledMoney`.

The stored integer is a millionth of the major unit, not a decimal PostgreSQL value. Although this
precision is sometimes described conversationally as microcents, the canonical unit is a
microunit of the major currency. One USD microcent would require a finer scale and is not the
contract.

## Exact Input and Formatting

Human-entered major-unit values are parsed from plain decimal strings with integer arithmetic:

- no signs, exponents, grouping separators, or locale-dependent decimal marks at the parsing layer;
- no more fractional digits than the target exponent or scale;
- no conversion through JavaScript `Number` before scaling;
- no acceptance followed by silent database rounding.

## PostgreSQL Contract

Tables may use one record-wide currency or a field-specific `*_currency_code` when independent
values require it. A profile or structured experience has one record currency, and all nested money
must match it. Changing that currency replaces or clears its monetary values atomically.

## Aggregation and Rounding

- Never add amounts from different currencies. Revenue and monetary analytics group by currency.
- Credit-limit medians use the lower observed `Money` value for even samples. This discrete median
  preserves the complete JSON-safe `Money` domain without unsafe scale-six multiplication.
- Bounded aggregates that intentionally interpolate between ordinary minor units return
  `ScaledMoney` only when their business domain guarantees the normalized amount remains JSON-safe.
  Unbounded MRR and community AI cost totals return `ScaledMoneyAggregate`.

## Provider-Raw Exception

Raw external-provider payloads remain faithful to the provider. In particular, Stripe event and
SDK fields may use provider-defined names and currency codes that are not in Vouchington's catalog.
Event ingestion must not retry forever merely because a new provider currency is unknown.
`membership_refunds.currency_code` therefore keeps the provider's raw text; comparisons to
first-party enum columns cast the enum to text rather than the provider value to the enum.

The exception ends at the provider boundary. First-party tables, API responses, tools, fixtures,
and client models normalize provider amounts to the integer money contracts. Any persisted raw
payload stays explicitly provider-owned and is not used as the first-party financial ledger.

## Related

- [Membership requirements](../../requirements/users/memberships.md)
- [Experience requirements](../../requirements/platform/experiences-spec.md)

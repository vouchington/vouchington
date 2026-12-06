# Stripe event processing

- Every processed event type is subscribed on each environment's EventBridge destination (private
  `vouchington-infra`); add the subscription in the same change.

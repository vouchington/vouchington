import { reportSection, runIpv6EgressVerification } from './verify-ipv6-egress-checks.mts'
import { reportApiEgressProxyConfig } from './verify-ipv6-egress-vpc-evidence.mts'

/** Runs every check, prints the evidence, and returns the exit code for the task. */
export async function runIpv6EgressTask(): Promise<0 | 1> {
  const { results, failures } = await runIpv6EgressVerification()
  if (failures.length > 0) {
    console.error(
      `::error::${failures.length}/${results.length} allowlisted hosts failed IPv6 verification: ${failures.map(f => f.host).join(', ')}`,
    )
  } else {
    console.log(
      `All ${results.length} allowlisted hosts resolved AAAA and were TLS-reachable over IPv6.`,
    )
  }

  // This reaches Valkey, which is VPC-internal — the only reason this ECS task exists
  // instead of running from a laptop (see A0 in the milestone-21 plan). It runs even when a host
  // failed, so one run shows all the evidence.
  const proxyConfigOk = await reportSection('api-egress-proxy-config', reportApiEgressProxyConfig)
  return failures.length === 0 && proxyConfigOk ? 0 : 1
}

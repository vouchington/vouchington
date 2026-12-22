export type CheckName = 'config-inventory-policy' | 'dependency-license-policy' | 'repo-file-policy'

export interface CheckResult {
  name: CheckName
  errors: string[]
  fixes?: string[]
}

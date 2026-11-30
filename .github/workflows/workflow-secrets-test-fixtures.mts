import type {
  ResolvedPermissions,
  WorkflowJobNode,
  WorkflowNode,
  WorkflowStep,
  WorkflowTopology,
} from 'no-mistakes'

const BASE_PERMISSIONS: ResolvedPermissions = {
  source: 'default',
  scopes: {},
  assumed_default: true,
}

export function fixtureWorkflow(
  id: string,
  path: string,
  options: { jobIds?: string[]; secretReferences?: string[] } = {},
): WorkflowNode {
  return {
    id,
    path,
    name: path,
    triggers: [],
    jobIds: options.jobIds ?? [],
    secretReferences: options.secretReferences,
    callable: false,
  }
}

export function fixtureJob(
  id: string,
  workflowId: string,
  options: { secretReferences?: string[]; steps?: WorkflowStep[] } = {},
): WorkflowJobNode {
  return {
    id,
    workflowId,
    key: id,
    kind: 'job',
    steps: options.steps ?? [],
    permissions: BASE_PERMISSIONS,
    secretReferences: options.secretReferences,
  }
}

export function fixtureTopology(
  workflows: WorkflowNode[],
  jobs: WorkflowJobNode[],
): WorkflowTopology {
  return { schemaVersion: 1, workflows, jobs, edges: [], diagnostics: [] }
}

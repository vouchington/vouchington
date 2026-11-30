import type { ProjectedScheduledJob, ScheduledJobManifest } from './types.mts'
import { validateScheduledJobManifests } from './validation.mts'

export function projectScheduledJobs(
  manifests: readonly ScheduledJobManifest[],
  orderedIds?: readonly string[],
): ProjectedScheduledJob[] {
  validateScheduledJobManifests(manifests)
  const projected = manifests.flatMap(manifest =>
    manifest.jobs.flatMap(job =>
      job.operatorSurfaces.flatMap(surface =>
        surface.kind === 'scheduled-jobs'
          ? [
              {
                id: surface.id,
                queue_name: manifest.queueName,
                job_name: job.template.name,
                schedule: surface.schedule,
                description: surface.description,
                trigger: surface.trigger,
              },
            ]
          : [],
      ),
    ),
  )
  if (orderedIds === undefined) return projected

  const byId = new Map(projected.map(job => [job.id, job]))
  const orderedIdSet = new Set(orderedIds)
  const duplicateIds = orderedIds.filter((id, index) => orderedIds.indexOf(id) !== index)
  const missingIds = [...byId.keys()].filter(id => !orderedIdSet.has(id))
  const unknownIds = orderedIds.filter(id => !byId.has(id))
  if (
    byId.size !== orderedIds.length ||
    orderedIdSet.size !== orderedIds.length ||
    unknownIds.length > 0
  ) {
    throw new Error(
      `Scheduled-job projection order must contain every projected id exactly once: missing=[${missingIds.join(', ')}], unknown=[${unknownIds.join(', ')}], duplicates=[${duplicateIds.join(', ')}]`,
    )
  }
  return orderedIds.map(id => byId.get(id)!)
}
